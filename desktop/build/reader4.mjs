// The preinstalled Electron distribution has a single architecture. Only the
// Chromium profile importer needs it. Tauri itself runs on the system WebKit.
import { build, Platform, Arch } from 'electron-builder'
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'

if (process.platform !== 'darwin') throw Error('Run on macOS')
const pkg = JSON.parse(readFileSync('package.json'))
const dir = resolve('dist/reader4')
mkdirSync(dir, {recursive: true})
copyFileSync('../next/electron-reader.cjs', dir+'/reader.cjs')
writeFileSync(dir+'/package.json', JSON.stringify({
  name:'nkdb-migration', productName:'Electron', main:'reader.cjs',
  author:pkg.author, version:process.env.NKDB_VERSION,
  description:'Local NKDB profile importer'
}))
await build({
  projectDir:dir, targets:Platform.MAC.createTarget(['dir'],Arch.universal), publish:'never',
  config:{
    appId:'app.nkdb.migration', productName:'Electron',
    electronVersion:pkg.devDependencies.electron, npmRebuild:false,
    directories:{output:'../reader-universal'},
    mac:{identity:null,notarize:false,hardenedRuntime:false,mergeASARs:true}
  }
})
