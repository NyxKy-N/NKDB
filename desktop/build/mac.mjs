import fs from 'node:fs';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {build, Platform, Arch} from 'electron-builder';
if(process.platform!=='darwin')throw Error('Use a Mac runner');
const pkg=JSON.parse(fs.readFileSync('package.json'));
const examWeb=execFileSync(process.execPath,['build/exam.mjs','--prepare-only'],{encoding:'utf8'}).trim().split('\n').at(-1);
for(const exam of [false,true]){
  const name=exam?'NKDB Exam':'NKDB', id=exam?'app.nkdb.exam':'app.nkdb.desktop';
  const dir=path.resolve('dist',exam?'mac-exam':'mac-standard');
  fs.mkdirSync(dir,{recursive:true});
  fs.cpSync(exam?examWeb:'web',dir+'/web',{recursive:true});
  const main=fs.readFileSync('main.js','utf8')
    .replace(/^const .*require\('electron-updater'\);/m,'')
    .replace(/function configureUpdater\(\) \{[\s\S]*?^\}/m,'')
    .replace('    configureUpdater();','')
    .replace(/    ipcMain.handle\('update:check'[\s\S]*?(?=    startServer\(\))/,'')
    .replace('app.isPackaged || !!UPDATE_URL','false')
    .replace('17872',exam?'17972':'17872')
    .replace('const PORT_TRIES = 20','const PORT_TRIES = 0')
    .replace('frame: false','frame: true')
    .replace('show: false','show: true')
    .replace("win.show();","win.show(); win.focus();")
    .replace('Menu.setApplicationMenu(null);',"require('./menu.cjs')(win);")
    .replace('const gotLock =',"fs.mkdirSync(path.join(app.getPath('appData'),'"+name+"'),{recursive:true});app.setPath('userData',path.join(app.getPath('appData'),'"+name+"'));\nconst gotLock =");
  if(main.includes('autoUpdater')||!main.includes('menu.cjs'))throw Error('shell mismatch');
  fs.writeFileSync(dir+'/main.js',main);
  fs.copyFileSync('build/menu.cjs',dir+'/menu.cjs');
  fs.writeFileSync(dir+'/preload.js',"require('electron').contextBridge.exposeInMainWorld('deepdbDesktop',{platform:'darwin'});");
  fs.writeFileSync(dir+'/package.json',JSON.stringify({name:exam?'nkdb-exam':'nkdb',productName:name,version:pkg.version,main:'main.js',description:pkg.description,author:pkg.author}));
  await build({projectDir:dir,targets:Platform.MAC.createTarget(['dir'],Arch.universal),publish:'never',
    config:{appId:id,productName:name,electronVersion:pkg.devDependencies.electron,npmRebuild:false,
      directories:{output:'../'+(exam?'exam':'standard')+'-osx'},
      mac:{icon:path.resolve('dist/NKDB.icns'),category:'public.app-category.education',identity:process.env.NKDB_SIGNED==='yes'?process.env.MAC_IDENTITY:null,
        notarize:false,hardenedRuntime:process.env.NKDB_SIGNED==='yes',darkModeSupport:true,mergeASARs:true}}});
}
