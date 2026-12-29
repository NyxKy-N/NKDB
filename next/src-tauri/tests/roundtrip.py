"""Run production SQLite readers/writers from each 4.x tag and this checkout.

Run with python next/src-tauri/tests/roundtrip.py from a clone with release tags
and cached desktop Cargo dependencies. Never opens an application profile.
"""
import shutil
import subprocess
import tempfile
from pathlib import Path

NATIVE = Path(__file__).resolve().parents[1]
ROOT = NATIVE.parents[1]
WORKSPACE = NATIVE / 'src/workspace.rs'
TAGS = ['v4.0.0', 'v4.0.1', 'v4.0.2', 'v4.0.3', 'v4.5.0']


def core(source):
    # Keep SQLite schema, load, delta codec, validation and commit verbatim.
    # The first Tauri handler is the boundary between native storage and IPC.
    code = source.split('#[tauri::command]')[0].replace('use tauri::Manager;', '')
    assert 'fn commit(' in code
    return code + r"""
    pub fn write(dir:&Path, rows:serde_json::Value) {
        let rows: Vec<Entry> = serde_json::from_value(rows).unwrap();
        validate_changes(&rows).unwrap();
        commit(&mut connect(dir).unwrap(), rows, false).unwrap();
    }
    pub fn read(dir:&Path) -> serde_json::Value {
        let db = connect(dir).unwrap();
        /*SEED*/
        let mut rows = load(&db).unwrap();
        rows.sort_by(|x,y| x.key.cmp(&y.key));
        serde_json::to_value(rows).unwrap()
    }
    """


TEST = r'''
use serde_json::{json, Value};
fn state(revision:i64, label:&str) -> Value {
    let attrs = json!([{"id":"f","name":"Numero","type":"VARCHAR(100)","key":true}]);
    let er = json!({"entities":[{"name":"中文","attributes":attrs}],
        "relationships":[{"id":"r","name":"Rel","attributes":attrs}],
        "isas":[{"totality":"t","exclusivity":"e"}]});
    let doc = json!({"data":{"er":er,"label":label,"padding":"Ω".repeat(40000)}});
    let history = json!({"pool":["AAH/"],"rows":[{"obj":{"database":{"pool":0},"draft":doc}}]});
    let mut rows = vec![];
    for (key,value) in [
        ("deepdb:2:projects",json!([{"id":"p","name":label}]).to_string()),
        ("designerdb:v1:draft:notes:p",doc.to_string()),
        ("designerdb:v1:index:p",json!([{"name":"record"}]).to_string()),
        ("file:p/db","AAH/".to_owned()),
        ("file:p/history",history.to_string()),
    ] {
        rows.push(json!({"key":key,"revision":revision,"value":value}));
    }
    Value::Array(rows)
}
fn current(rev:i64, label:&str) -> Value {
    let mut rows = state(rev,label);
    for key in ["deepdb:2:spaces", "deepdb:2:moves"] {
        rows.as_array_mut().unwrap().push(json!({"key":key,"revision":1,"value":"[]"}));
    }
    rows.as_array_mut().unwrap().sort_by(|a,b| a["key"].as_str().cmp(&b["key"].as_str()));
    rows
}
fn versions(revision:i64,count:usize,label:&str) -> Value {
    let rows: Vec<_> = (0..count).map(|i|json!({
        "revisionId":format!("rev-{i}"), "pinned":i>=30,
        "obj":{"name":label,"database":{"pool":0,"name":"附件"},
            "data":{"er":{"model":{"entities":[{"name":"中文","candidateKeys":[["key"]]}]}},
                "lintConfig":{"rules":["original"]},"notes":{"text":"Ω".repeat(2200)}}}
    })).collect();
    json!([{"key":"file:p/history","revision":revision,
        "value":json!({"pool":["AAH/"],"rows":rows}).to_string()}])
}
fn library(revision:i64,label:&str) -> Value {
    let mut changes=vec![json!({"key":"deepdb:2:projects","revision":revision,
        "value":json!([{"id":"local","name":label,"folder":"工程","workspaceId":"home"}]).to_string()})];
    for kind in ["er","ra","noer","translater"] {
        let name="同名:Shop";
        let model=json!({"name":name,"label":label,"kind":kind,"nested":{"lang":"中文"}});
        for (prefix,entry) in [
            (format!("index:{kind}"),json!([{"name":name,"savedAt":revision}])),
            (format!("{kind}:{name}"),json!({"kind":kind,"name":name,"savedAt":revision,"model":model})),
            (format!("draft:{kind}"),json!({"kind":kind,"data":{"model":model}})),
        ] {
            changes.push(json!({"key":format!("designerdb:v1:{prefix}"),"revision":revision,
                "value":entry.to_string()}));
        }
    }
    Value::Array(changes)
}
fn main() {
'''


def exercise(tag, name):
    return r'''
    {
        let tmp = tempfile::tempdir().unwrap();
        let dir = tmp.path();
        OLD::write(dir, state(0,"Original"));
        OLD::write(dir, state(1,"4.x 修改"));
        let original = OLD::read(dir);
        assert_eq!(original,state(2,"4.x 修改"));
        assert_eq!(latest::read(dir),original);
        let mut changes = current(2,"5.x 修改");
        for row in changes.as_array_mut().unwrap() {
            if row["revision"]==1 { row["revision"]=json!(0); }
        }
        latest::write(dir, changes);
        assert_eq!(OLD::read(dir),current(3,"5.x 修改"));
        OLD::write(dir, state(3,"4.x 回退后"));
        let after = current(4,"4.x 回退后");
        assert_eq!(latest::read(dir),after);
        let frozen=latest::history::backups(dir);
        assert_eq!(frozen.len(),1);
        let snapshots:Vec<Value>=frozen.iter().map(|s|serde_json::from_str(s).unwrap()).collect();
        assert!(snapshots.iter().any(|s|s["current"]["database"]=="AAH/" && s["rows"][0]["obj"]["draft"]["data"]["label"]=="5.x 修改"));
        assert!(snapshots.iter().any(|s|s["current"]["drafts"]["notes"].as_str().is_some_and(|s|s.contains("5.x 修改"))));
        let restored = latest::upgrade::copy_for_test(dir);
        assert_eq!(OLD::read(&restored),original);
        assert_eq!(latest::read(dir),after);
        println!("PASS TAG -> 5.x -> TAG -> 5.x and recovered original");
    }
    {
        let tmp = tempfile::tempdir().unwrap();
        let dir = tmp.path();
        OLD::write(dir, versions(0,30,"First"));
        latest::read(dir);
        for i in 0..3 {
            let rev = 1+2*i;
            let saved = versions(rev,70,&format!("5.x {i}"));
            latest::write(dir,saved.clone());
            assert_eq!(OLD::read(dir)[0]["value"],saved[0]["value"]);
            let edited = versions(rev+1,30,&format!("4.x {i}"));
            OLD::write(dir,edited.clone());
            assert_eq!(latest::read(dir)[0]["value"],edited[0]["value"]);
            let backups = latest::history::backups(dir);
            assert_eq!(backups.len(),(i+1) as usize);
            assert_eq!(backups[0],saved[0]["value"]);
            assert_eq!(backups.last().unwrap(),&versions(1,70,"5.x 0")[0]["value"]);
        }
        println!("PASS TAG three rollback cycles with 70/30 versions, model and attachment pool");
    }
    {
        let tmp = tempfile::tempdir().unwrap();
        let dir = tmp.path();
        OLD::write(dir,library(0,"Original"));
        latest::read(dir);
        for cycle in 0..3 {
            let revision = 1+2*cycle;
            let protected = format!("5.x {cycle}");
            latest::write(dir,library(revision,&protected));
            let saved = OLD::read(dir);
            assert!(saved.as_array().unwrap().iter().all(|row|
                row["key"].as_str().unwrap().contains(":index:")||row["value"].as_str().unwrap().contains(&protected)));
            OLD::write(dir,library(revision+1,&format!("4.x {cycle}")));
            let edited = OLD::read(dir);
            assert_eq!(latest::read(dir),edited);
            let backups = latest::history::backups(dir);
            assert_eq!(backups.len(),5*(cycle+1) as usize);
            let copies:Vec<Value> = backups.iter().map(|s|serde_json::from_str(s).unwrap()).collect();
            for n in 0..=cycle {
                let expected=format!("5.x {n}");
                let project=copies.iter().find(|r|r["project"]["name"]==expected).unwrap();
                assert_eq!(project["current"]["name"],expected);
                assert_eq!(project["project"]["folder"],"工程");
                assert_eq!(project["project"]["workspaceId"],"home");
                for kind in ["er","ra","noer","translater"] {
                    let draft=|r:&Value|->Value {
                        serde_json::from_str::<Value>(r["current"]["drafts"][kind].as_str().unwrap()).unwrap()["data"]["model"].clone()
                    };
                    let original=draft(project);
                    assert_eq!(original["label"],expected);
                    assert_eq!(original["kind"],kind);
                    assert_eq!(copies.iter().filter(|r|r["current"]["name"]=="同名:Shop" &&
                        r["current"]["drafts"][kind].is_string() && draft(r)==original).count(),1);
                }
            }
            assert_eq!(OLD::read(dir),edited);
        }
        println!("PASS TAG three cycles preserving project metadata, four drafts and same-name library models");
    }
    '''.replace('OLD', name).replace('TAG', tag)


with tempfile.TemporaryDirectory(prefix='nkdb-sqlite-matrix-') as name:
    directory = Path(name)
    src = directory / 'src'
    (src/'latest/upgrade').mkdir(parents=True)
    shutil.copyfile(NATIVE/'src/workspace/upgrade/projects.rs', src/'latest/upgrade/projects.rs')
    storage = (NATIVE/'src/storage.rs').read_text(encoding='utf-8')
    storage = storage.split('#[tauri::command]')[0].replace('use tauri::Manager;', '')
    # Omit the Tauri-specific path lookup; only fixture paths are available.
    storage = storage[:storage.index('fn dir(')] + storage[storage.index('pub(crate) fn file('):]
    (src/'storage.rs').write_text(storage, encoding='utf-8')
    shutil.copyfile(NATIVE/'Cargo.lock', directory/'Cargo.lock')
    deps = ('serde ', 'serde_json ', 'tempfile ', 'rusqlite ', 'crc32fast ')
    lines = (NATIVE/'Cargo.toml').read_text(encoding='utf-8').splitlines()
    manifest = '[package]\nname="nkdb-sqlite-matrix"\nversion="0.1.0"\nedition="2024"\n[dependencies]\n'
    (directory/'Cargo.toml').write_text(manifest + '\n'.join(x for x in lines if x.startswith(deps)), encoding='utf-8')
    latest = core(WORKSPACE.read_text(encoding='utf-8')).replace('/*SEED*/','let mut db = db; history::reconcile(&mut db).unwrap();')
    (src/'latest.rs').write_text(latest, encoding='utf-8')
    history = (NATIVE/'src/workspace/history.rs').read_text(encoding='utf-8')
    history = history.split('async fn with_db')[0].replace('use tauri::Manager;', '')
    (src/'latest/history.rs').write_text(history + '''
        pub fn backups(dir:&std::path::Path) -> Vec<String> {
            let db = connect(dir).unwrap();
            list(&db).unwrap().iter().map(|b|archive(&db,b.id.parse().unwrap()).unwrap()).collect()
        }
    ''', encoding='utf-8')
    upgrade = (NATIVE/'src/workspace/upgrade.rs').read_text(encoding='utf-8')
    upgrade = upgrade.split('#[tauri::command]')[0].replace('use tauri::Manager;', '')
    (src/'latest/upgrade.rs').write_text(upgrade + '''
        pub fn copy_for_test(dir:&Path) -> PathBuf { recover(dir).unwrap() }
    ''', encoding='utf-8')
    main = '#![allow(dead_code, unused_imports)]\nmod storage;\nmod latest;\n'
    tests = TEST
    for i, tag in enumerate(TAGS):
        release = subprocess.check_output(['git', 'show', f'{tag}:next/src-tauri/src/workspace.rs'], cwd=ROOT)
        module = f'tag{i}'
        (src/f'{module}.rs').write_text(core(release.decode('utf-8')), encoding='utf-8')
        main += f'mod {module};\n'
        tests += exercise(tag, module)
    (src/'main.rs').write_text(main + tests + '}\n', encoding='utf-8')
    subprocess.run(['cargo', 'run', '--offline', '--quiet'], cwd=directory, check=True)
