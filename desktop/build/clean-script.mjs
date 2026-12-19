import { parse } from 'acorn';

// Only edit the isolated packaging copy. Reject changed source anchors so a
// future refactor cannot silently reintroduce a feature into this edition.
const parseJS = source => parse(source, { ecmaVersion: 'latest' });
const actions = new Set(['locate-check','sample', 'gen', 'copy-expr', 'export-expr', 'copy-schema', 'export-sql']);
const excluded = {
  er: ['cardHint','renderChecks','sampleModel', 'renderSchema', 'rebuildOutputs', 'schemaGroupKey', 'schemaGroupByFk', 'schemaTextOf', 'schemaSqlOf'],
  'er-schema': ['build', 'identifierRelsNote'],
  noer: ['checks','renderChecks','sampleModel'],
  ra: ['schemaNames','schemaOf','checks','renderChecks','sampleModel', 'renderExpr', 'exprOf', 'exportExpr', 'copyExpr'],
  translater: ['validate','renderDone','sampleModel', 'translateAll', 'ddlType', 'ddlOf', 'isSqlUnlocked'],
  studio: ['ddl'],
};

export function cleanScript(file, source) {
  let s = source.replaceAll('\r\n', '\n');
  const omit = (start, end, replacement = '') => {
    const a = s.indexOf(start);
    const b = s.indexOf(end, a + start.length);
    if (a < 0 || b < 0) throw Error('Missing build anchor in ' + file + ': ' + start);
    s = s.slice(0, a) + replacement + s.slice(b);
  };
  if (file === 'i18n-dict') {
    omit('    "已解锁 Translate 与 SQL DDL 选项"', '  };\n  Object.keys(m).forEach');
  }
  if (file === 'core') {
    omit('  const SQL_UNLOCK_KEY', '  return {\n    util: util,');
    s = s.replace(/^    (setSqlUnlocked|sqlUnlocked): .*$/gm, '');
  }
  if (file === 'app') {
    omit("  document.addEventListener('click', function(e) {\n    if (!DDB.sqlUnlocked()", '\n})();');
    s = s.replace(' data-author-avatar ', ' ');
  }
  if (file === 'er-schema') {
    s = s.replace('build: build, ', '').replace(/^.*ERSCHEMA\.build.*$/m, '');
  }
  if (file === 'er') {
    s = s.replace("if(name==='schema'&&!DDB.sqlUnlocked())return;", '')
      .replace(", '#erTabSchema'", '').replace("(name === 'schema' ? panels[2] : panels[0])", 'panels[0]')
      .replace('schema: null,', '').replace('，或载入示例', '');
  }
  if (file === 'noer') s = s.replace('<br>或载入示例模型快速体验', '').replace(/^  const SAMPLE_IDS = .*$/m, '');
  if (file === 'ra') {
    omit("          '<div class=\"insp-section\"><div class=\"insp-title\">表达式", '        return;', "          '</div>';\n");
    s = s.replaceAll(", expr: '#raTabExpr'", '').replace("else if (name === 'expr') renderExpr();", '')
      .replace('，或先点「示例」', '');
  }
  if (file === 'live') {
    omit("      const done = root.querySelector('[data-tr=done]');","      const sourcePane =");
    s = s.replace("['download-sql', 'SQL'],", '');
  }
  if (file === 'studio') {
    omit('  const restricted =', '  const button =');
    omit('            (schema\n', "            '<h2>' +");
    s = s.replace("blocked(k) ? '' : ", '').replaceAll('.filter(([key]) => !blocked(key))', '')
      .replace('if (blocked(b.dataset.do)) return;', '')
      .replace('const schema = DDB.sqlUnlocked() && m && ERSCHEMA.build(m);', '')
      .replace("(schema ? '04' : '02')", "'02'").replace("pre(get('sql')?.code || '')", "''");
  }
  if (file === 'translater') {
    omit('    if (window.DDB && DDB.sqlUnlocked', '    return out.');
    omit('      var ddl = isSqlUnlocked()', '    }\n    function clear()');
    omit('      var outTab = ', '      var btn = e.target.closest(\'[data-tr]\')');
    omit("      else if (act === 'sample')", "      else if (act === 'add-table')");
    omit("      else if (act === 'download-sql')", "      else if (act === 'download-md')");
    omit('      \'    <div class="tr-out-tabs"', '      \'    <button type="button" class="btn btn--sm" data-tr="copy"', "      '<span>Schema</span>',\n");
    s = s.replace(/^  \/\* Real CREATE TABLE DDL:.*$/m, '').replace(", outMode: 'schema'", '').replace(", outSqlEl = $('#trOutSql')", '')
      .replace(",sql:isSqlUnlocked()?ddlOf(state.tables,state.model?.name):''", '')
      .replace("state.outMode === 'sql' ? ddlOf(state.tables, modelName) : ", '')
      .replace("(state.outMode === 'sql' ? 'SQL DDL copied' : 'Schema copied')", "'Schema copied'");
  }

  if(file==='app') s=s.replaceAll("'assets/js/er-schema.js',",'');
  if(file==='studio') omit("            '<h2>' +\n            '02' +","          : '') +","            ''\n");
  if(file==='er') {
    s=s.replace('isFull?ERSCHEMA.checks(state.model).length:null','null');
    omit('    if (typeof ERSCHEMA', '  function convertItemsModel', "    return '';\n  }\n");
    omit("        (isFull ? '<div class=\"kv\"><span class=\"k\">检查", "\n");
    s=s.replace(", '#erTabChecks'",'').replace("name === 'checks' ? panels[1] : panels[0]","panels[0]");
  }
  if(file==='noer') omit("      const pInsp = $('#noerTabInsp')", '    function updateToolbar()', "      $('#noerTabInsp').classList.remove('hidden');\n    }\n");
  if(file==='ra') {
    s=s.replaceAll(", checks: '#raTabChecks'",'');
    omit("        if (name === 'checks') renderChecks();","        setTab(name);");
  }
  if(file==='translater') {
    omit("      else if (act === 'done')","\n");
    s=s.replace(", doneEl = $('#trDone')",'').replace("doneEl.innerHTML = '';",'');
  }
  if(file==='ra') s=s.replaceAll('const names = schemaNames(n);','const names = null;');
  // Source annotations delimit standard-only inspector content.
  while(s.includes('/* standard:start */')) {
    omit('/* standard:start */','/* standard:end */');
    s=s.replace('/* standard:end */','');
  }
  const remove = new Set(excluded[file]);
  const cuts = [];
  function walk(node) {
    if (!node?.type) return;
    if (node.type === 'FunctionDeclaration' && remove.delete(node.id.name) ||
        node.type === 'SwitchCase' && actions.has(node.test?.value) ||
        node.type === 'ExpressionStatement' && node.expression.type === 'CallExpression' &&
        (node.expression.arguments[0]?.value === 'ddb:sql-unlock' ||
         ['renderChecks','renderExpr', 'renderSchema', 'rebuildOutputs'].includes(node.expression.callee.name))) {
      cuts.push([node.start, node.end]);
      return;
    }
    for (const child of Object.values(node)) Array.isArray(child) ? child.forEach(walk) : walk(child);
  }
  walk(parseJS(s));
  if (remove.size) throw Error(file + ': missing declarations ' + [...remove]);
  for (const [a,b] of cuts.reverse()) s = s.slice(0,a) + s.slice(b);
  s = s.replace(/^\s*'[^\n]*(?:data-sql-feature|data-(?:act|tr)="(?:gen|sample)"|data-tr="done"|id="trDone"|data-tab="(?:checks|expr|schema)"|id="(?:er|noer|ra)TabChecks"|id="(?:erTabSchema|raTabExpr)")[^\n]*',\s*$/gm, '');
  parseJS(s);
  const leftover = s.match(/cardHint|schemaNames|schemaOf|renderChecks|ERSCHEMA\.checks|data-tab="checks"|Translate & SQL DDL|download-sql|sqlUnlocked|devsql|wireAuthorEasterEgg|data-author-avatar|sql-unlock|data-sql-feature|sampleModel|translateAll|ddlOf|exprOf|ERSCHEMA\.build|schemaSqlOf|renderSchema|renderExpr|outSqlEl|data-tr="translate"|data-act="(?:gen|sample)"/i);
  if (leftover) throw Error(file + ': unexpected ' + leftover[0]);
  return s;
}
