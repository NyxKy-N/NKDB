import type {ReportHooks,Model} from './report'
type Column={name:string,type?:string,nn?:boolean,uniq?:boolean,pk?:boolean,fkGroup?:string,
  fk?:{table:string,group?:string,column:string}}
type Linked=Column & {fk:NonNullable<Column['fk']>}
type Schema={tables:{name:string,columns:Column[],uniqueGroups?:string[][]}[]}
declare const ERSCHEMA:{build:(model:Model)=>Schema,checks:(model:Model)=>{msg?:string,text?:string,message?:string}[]}
declare const DDB:{sqlUnlocked:()=>boolean}
declare const DDB_I18N:{text:(value:string)=>string}
const translate=(value:string)=>DDB_I18N.text(value)||value
const quote=(s:string)=>'"'+s.replaceAll('"','""')+'"'
  function ddl(schema:Schema) {
    return schema
      .tables.map((x) => {
        const cols = x.columns.map(
          (c) =>
            quote(c.name) + ' ' + (c.type || 'TEXT') + (c.nn ? ' NOT NULL' : '') + (c.uniq ? ' UNIQUE' : ''),
        );
        const keys = x.columns.filter((c) => c.pk).map((c) => quote(c.name));
        if (keys.length) cols.push('PRIMARY KEY (' + keys.join(', ') + ')');
        for (const g of x.uniqueGroups || [])
          if (g.length) cols.push('UNIQUE (' + g.map(quote).join(', ') + ')');
        const groups = new Map<string, Linked[]>();
        for (const c of x.columns)
          if (c.fk?.table) {
            const k = c.fk.group || c.fkGroup || c.fk.table;
            const group = groups.get(k) || [];
            group.push({...c,fk:c.fk});
            groups.set(k, group);
          }
        for (const group of groups.values())
          cols.push(
            'FOREIGN KEY (' +
              group.map((c) => quote(c.name)).join(',') +
              ') REFERENCES ' +
              quote(group[0].fk.table) +
              ' (' +
              group.map((c) => quote(c.fk.column)).join(',') +
              ')',
          );
        return 'CREATE TABLE ' + quote(x.name) + ' (\n  ' + cols.join(',\n  ') + '\n);';
      })
      .join('\n\n');
  }


export function reportExtras(get:(key:string)=>Record<string,string>,pre:(v:string)=>string):Pick<ReportHooks,'extras'|'sql'>{
  return {
      extras:(m,rt)=>{
        const schema=DDB.sqlUnlocked()&&ERSCHEMA.build(m)
        return (schema?'<h2>02 / '+rt('Schema','Schema','关系模式')+'</h2>'+pre(schema.tables.map(x=>x.name+'('+x.columns.map(c=>c.name).join(', ')+')').join('\n'))+
          '<h2>03 / SQL</h2>'+pre(get('translater')?.sql||ddl(schema)):'')+
          '<h2>'+(schema?'04':'02')+' / '+rt('Checks','Controlli','检查')+'</h2>'+pre(ERSCHEMA.checks(m).map(x=>translate(x.msg||x.text||x.message||"")).join('\n')||'✓')
      },sql:()=>pre(get('sql')?.code||'')

  }
}
