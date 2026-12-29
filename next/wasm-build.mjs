import {execFileSync} from 'node:child_process'
import {copyFileSync} from 'node:fs'
process.chdir(import.meta.dirname)
execFileSync('cargo',['build','--locked','--manifest-path','src-tauri/Cargo.toml','--release','-p','nkdb-geometry','--target','wasm32-unknown-unknown'],{stdio:'inherit'})
copyFileSync('src-tauri/target/wasm32-unknown-unknown/release/nkdb_geometry.wasm','geometry/relax.wasm')
