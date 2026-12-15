const fs = require('node:fs'),
  path = require('node:path'),
  esbuild = require('esbuild');
process.chdir(__dirname);
const out = '../../assets/vendor/';
const wasm = fs.readFileSync('node_modules/sql.js/dist/sql-wasm-inline.js', 'utf8');
const worker = fs.readFileSync('engine.js', 'utf8');
fs.writeFileSync(out + 'sqlite.js', 'window.sqlWorkerSource=' + JSON.stringify(wasm + '\n' + worker) + ';');
esbuild.buildSync({
  entryPoints: ['extras.js'],
  outfile: out + 'extras.js',
  minify: true,
  bundle: true,
  legalComments: 'inline',
});
const notices = [];
for (const pkg of Object.keys(require('./package-lock.json').packages)) {
  if (!pkg || pkg.includes('esbuild')) continue;
  const license = fs.readdirSync(pkg).find((x) => /^licen[cs]e(\.md|\.txt)?$/i.test(x));
  if (license) notices.push(pkg + '\n' + fs.readFileSync(path.join(pkg, license), 'utf8'));
}
fs.writeFileSync(
  out + 'NOTICE.txt',
  notices
    .join('\n\n')
    .replace(/[ \t]+$/gm, '')
    .trim() + '\n',
);
