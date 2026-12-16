import './prepare.mjs';
import {cleanScript} from './clean-script.mjs';
import fs from 'node:fs';
import {build, Platform} from 'electron-builder';

const pkg=JSON.parse(fs.readFileSync('package.json'));
fs.mkdirSync('dist',{recursive:true});
const projectDir=fs.mkdtempSync('dist/clean-src-');
const dest=projectDir+'/web';
fs.cpSync('web',dest,{recursive:true});
for (const file of ['app','core','er-schema','er','noer','ra','studio','translater','workspace','live','i18n-dict']) {
  const path = dest + '/assets/js/' + file + '.js';
  fs.writeFileSync(path, cleanScript(file, fs.readFileSync(path, 'utf8')));
}
for (const name of ['studio','editorial-ui']) {
  const path = dest + '/assets/css/' + name + '.css';
  const css = fs.readFileSync(path, 'utf8')
    .replace(/html:not\(\[data-sql-unlock=.1.\]\)[^}]*}/g, '')
    .replace(/\/\* Secret author-avatar .*?\*\//g, '')
    .replace(/\.about-avatar\[data-author-avatar\][^}]*}/g, '')
    .replace(", [data-tr='sample']", '');
  fs.writeFileSync(path, css);
}
if (process.argv.includes('--prepare-only')) {
  console.log(dest);
  process.exit(0);
}
const main=fs.readFileSync('main.js','utf8').replace(/^const .*require\('electron-updater'\);/m,'').replace(/function configureUpdater\(\) \{[\s\S]*?^\}/m,'').replace('17872','17972')
 .replace('    configureUpdater();','').replace('app.isPackaged || !!UPDATE_URL','false')
 .replace(/    ipcMain.handle\('update:check'[\s\S]*?(?=    startServer\(\))/,'');
if(main.includes('ipcMain.handle(\'update:')||main.includes('    configureUpdater();'))throw Error('update isolation');
fs.writeFileSync(projectDir+'/main.js',main);
fs.copyFileSync('preload.js',projectDir+'/preload.js');
const config=pkg.build;
config.appId='app.deepdb.clean';
config.productName=config.nsis.shortcutName='deepDB Clean';
config.extraMetadata={name:'deepdb-clean',productName:config.productName};
config.directories={output:'../clean-win-'+pkg.version,buildResources:'../../build'};
config.win.icon='../../build/icon.png';
config.electronVersion=pkg.devDependencies.electron;
config.npmRebuild=false;
for(const k of ['win','nsis','portable'])config[k].artifactName=config[k].artifactName.replace('deepDB-','deepDB-Clean-');
config.publish=null;
delete pkg.build;
delete pkg.scripts;
delete pkg.devDependencies;
delete pkg.dependencies;
fs.writeFileSync(projectDir+'/package.json',JSON.stringify({...pkg,...config.extraMetadata}));
await build({projectDir,targets:Platform.WINDOWS.createTarget(),config,publish:'never'});
