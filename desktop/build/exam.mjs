import './prepare.mjs';
import {stripExam} from './strip-exam.mjs';
import fs from 'node:fs';
import {build, Platform} from 'electron-builder';

const features=JSON.parse(fs.readFileSync('build/features.exam.json'));
if(features.checks || features.automaticUpdates || features.port===17872) throw Error('Exam capability mismatch');
const pkg=JSON.parse(fs.readFileSync('package.json'));
fs.mkdirSync('dist',{recursive:true});
const projectDir=fs.mkdtempSync('dist/exam-src-');
const dest=projectDir+'/web';
fs.cpSync('web',dest,{recursive:true});
stripExam(dest);
if (process.argv.includes('--prepare-only')) {
  console.log(dest);
  process.exit(0);
}
const main=fs.readFileSync('main.js','utf8').replace(/^const .*require\('electron-updater'\);/m,'').replace(/function configureUpdater\(\) \{[\s\S]*?^\}/m,'').replace('17872',String(features.port))
 .replace('    configureUpdater();','').replace('app.isPackaged || !!UPDATE_URL','false')
 .replace(/    ipcMain.handle\('update:check'[\s\S]*?(?=    startServer\(\))/,'');
if(main.includes('ipcMain.handle(\'update:')||main.includes('    configureUpdater();'))throw Error('update isolation');
fs.writeFileSync(projectDir+'/main.js',main);
const preload=fs.readFileSync('preload.js','utf8');
fs.writeFileSync(projectDir+'/preload.js',preload.slice(0,preload.indexOf('api.update ='))+preload.slice(preload.indexOf('contextBridge.exposeInMainWorld')));
const config=pkg.build;
config.appId=features.appId;
config.productName=config.nsis.shortcutName='NKDB Exam';
config.extraMetadata={name:'nkdb-exam',productName:config.productName};
config.directories={output:'../exam-win-'+pkg.version,buildResources:'../../build'};
config.win.icon='../../build/icon.png';
config.electronVersion=pkg.devDependencies.electron;
config.npmRebuild=false;
for(const k of ['win','nsis'])config[k].artifactName=config[k].artifactName.replace('NKDB-','NKDB-Exam-');
config.publish=null;
delete pkg.build;
delete pkg.scripts;
delete pkg.devDependencies;
delete pkg.dependencies;
fs.writeFileSync(projectDir+'/package.json',JSON.stringify({...pkg,...config.extraMetadata}));
await build({projectDir,targets:Platform.WINDOWS.createTarget(),config,publish:'never'});
