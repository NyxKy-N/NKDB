import fs from 'node:fs';
import {cleanScript} from './clean-script.mjs';
export function stripExam(dest, compiled=new Set()) {
for (const file of ['app','core','er-schema','er','noer','ra','studio','translater','workspace','live','i18n-dict']) {
  if(compiled.has(file))continue;
  const path = dest + '/assets/js/' + file + '.js';
  if(file==='er-schema'){fs.unlinkSync(path);continue;}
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
{
 const path=dest+'/index.html';
 fs.writeFileSync(path,fs.readFileSync(path,'utf8').replace("'er-schema',",""));
}
fs.appendFileSync(dest+'/assets/js/version.js',"self.NKDB_EDITION='exam';\n");
}
