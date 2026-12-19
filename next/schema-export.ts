declare const __EXAM__:boolean
type Reference={column?:string,table?:string,group?:string}
type Attr={name:string,pk?:boolean,fk?:boolean,_fkGroup?:string,_fk?:Reference,_uniq?:boolean,_nn?:boolean,_type?:string}
type Table={name:string,attrs:Attr[],_uniqueGroups?:string[][]}
type Model={tables:{name:string,columns:{name:string,type?:string,pk?:boolean,fk?:Reference,uniq?:boolean,nn?:boolean}[],uniqueGroups?:string[][]}[]}
type Group={type:'fkGroup',attrs:Attr[],table:string}
type Ref={target:string,cols:string[],refs:string[]}
function ddlType(a:Attr){
  const schema=(window as Window&{ERSCHEMA?:{inferType?:(name:string)=>string}}).ERSCHEMA
  return a._type?String(a._type).toUpperCase():schema?.inferType?.(a.name)||'VARCHAR(255)'
}
function fromModel(schema:Model):Table[]{
  return (schema?.tables||[]).map(t=>({
    name:t.name,_uniqueGroups:t.uniqueGroups,
    attrs:(t.columns||[]).map(a=>({
      name:a.name,pk:a.pk,fk:!!a.fk,_fk:a.fk,_uniq:a.uniq,_nn:a.nn,_type:a.type,
      _fkGroup:a.fk?.group?'group:'+a.fk.group:a.fk?.table?'table:'+a.fk.table.toUpperCase():undefined
    }))
  }))
}
function schemaTextOf(schema:Model){
  return fromModel(schema).map(t=>t.name+' ('+tableNotationParts(t).join(', ')+')').join('\n')
}
function schemaSqlOf(schema:Model){
  const ident=(s:string)=>String(s||'').replace(/[^A-Za-z0-9_\u4e00-\u9fff]+/g,'_')
  return fromModel(schema).map(t=>{
    const keys=t.attrs.filter(a=>a.pk)
    const refs=new Map<string,Ref>()
    const lines=t.attrs.map(a=>{
      let value='  '+ident(a.name)+' '+(a._type||'VARCHAR(255)')
      if(a.pk&&keys.length===1)value+=' PRIMARY KEY'
      else if(a._nn)value+=' NOT NULL'
      if(a._uniq)value+=' UNIQUE'
      if(a._fk?.column&&a._fk.table){
        const target=ident(a._fk.table)
        const key=JSON.stringify([a._fkGroup,target])
        const ref=refs.get(key)||{target,cols:[] as string[],refs:[] as string[]}
        ref.cols.push(ident(a.name))
        ref.refs.push(ident(a._fk.column))
        refs.set(key,ref)
      }
      return value
    })
    if(keys.length>1)lines.push('  PRIMARY KEY ('+keys.map(a=>ident(a.name)).join(', ')+')')
    for(const g of t._uniqueGroups||[])if(g?.length)lines.push('  UNIQUE ('+g.map(ident).join(', ')+')')
    for(const f of refs.values())lines.push('  FOREIGN KEY ('+f.cols.join(', ')+') REFERENCES '+f.target+' ('+f.refs.join(', ')+')')
    return 'CREATE TABLE '+ident(t.name)+' (\n'+lines.join(',\n')+'\n);'
  }).join('\n\n')
}
function safeFileBase(name:string) {
  const v = String(name || '').trim().replace(/[\\/:*?"<>|]+/g, '_').replace(/\s+/g, '-');
  return v ? v + '-' : '';
}
function sqlName(name:string) { return String(name || '').replace(/[^A-Za-z0-9_]+/g, '_').toUpperCase(); }
function fkGroupKey(a:Attr) {
  if (!a || !a.fk) return null;
  if (a._fkGroup) return 'manual:' + a._fkGroup;
  if (a._fk && a._fk.group) return 'ref:' + a._fk.group;
  if (a._fk && a._fk.table) return 'tbl:' + sqlName(a._fk.table);
  return null;
}
function groupAttrsByFk(attrs:Attr[]) {
  const counts:Record<string,number> = {};
  (attrs || []).forEach(function (a) {
    const k = fkGroupKey(a);
    if (k) counts[k] = (counts[k] || 0) + 1;
  });
  const groups:Record<string,Group> = {};
  const out:(Group|{type:'single',attr:Attr})[] = [];
  (attrs || []).forEach(function (a) {
    const k = fkGroupKey(a);
    if (k && counts[k] > 1) {
      if (!groups[k]) {
        groups[k] = { type: 'fkGroup', attrs: [], table: a._fk && a._fk.table ? sqlName(a._fk.table) : '' };
        out.push(groups[k]);
      }
      groups[k].attrs.push(a);
    } else {
      out.push({ type: 'single', attr: a });
    }
  });
  return out;
}
function collectTableFkRefs(t:Table) {
  const order:Ref[] = [];
  const byKey:Record<string,Ref> = {};
  (t.attrs || []).forEach(function (a) {
    if (!(a._fk && a._fk.table && a._fk.column)) return;
    const target = sqlName(a._fk.table);
    const k = (fkGroupKey(a) || ('col:' + a.name)) + '|' + target;
    if (!byKey[k]) {
      byKey[k] = { target: target, cols: [], refs: [] };
      order.push(byKey[k]);
    }
    byKey[k].cols.push(a.name);
    byKey[k].refs.push(a._fk.column);
  });
  return order;
}
function tableNotationParts(t:Table) {
  const attrs = t.attrs || [];
  const pkAttrs = attrs.filter(function (a) { return a.pk; });
  const restAttrs = attrs.filter(function (a) { return !a.pk; });
  const parts:string[] = [];
  if (pkAttrs.length === 1) {
    const p = pkAttrs[0];
    parts.push(p.name + '(PK)' + (p.fk ? '(FK)' : '') + (p._uniq ? '(UQ)' : ''));
  } else if (pkAttrs.length > 1) {
    const pkInner = groupAttrsByFk(pkAttrs).map(function (item) {
      if (item.type === 'fkGroup') {
        return '(' + item.attrs.map(function (a) { return a.name; }).join(', ') + ')(FK)';
      }
      return item.attr.name + (item.attr.fk ? '(FK)' : '');
    }).join(', ');
    parts.push('(' + pkInner + ')(PK)');
  }
  groupAttrsByFk(restAttrs).forEach(function (item) {
    if (item.type === 'fkGroup') {
      parts.push('(' + item.attrs.map(function (a) { return a.name; }).join(', ') + ')(FK)');
    } else {
      const a = item.attr;
      parts.push(a.name + (a.fk ? '(FK)' : '') + (a._uniq ? '(UQ)' : ''));
    }
  });
  return parts;
}
function textOf(tables:Table[], modelName:string) {
  const list = (tables || []).filter(function (t) { return t.name || t.attrs.length; });
  if (!list.length) return '';
  const lines:string[] = [];
  if (modelName) lines.push('-- Relational Schema: ' + modelName, '');
  list.forEach(function (t) {
    lines.push((t.name || '?') + ' (' + tableNotationParts(t).join(', ') + ')');
  });
  const fkLines:string[] = [];
  const uqLines:string[] = [];
  list.forEach(function (t) {
    collectTableFkRefs(t).forEach(function (f) {
      if (f.cols.length > 1) {
        fkLines.push('  ' + (t.name || '?') + ' (' + f.cols.join(', ') + ') -> ' + f.target + ' (' + f.refs.join(', ') + ')');
      } else {
        fkLines.push('  ' + (t.name || '?') + '.' + f.cols[0] + ' -> ' + f.target + '.' + f.refs[0]);
      }
    });
    const singleUq = t.attrs.filter(function (a) { return a._uniq; }).map(function (a) { return a.name; });
    if (singleUq.length) uqLines.push('  ' + (t.name || '?') + ' (' + singleUq.join(', ') + ')');
    (t._uniqueGroups || []).forEach(function (grp) {
      if (grp && grp.length) uqLines.push('  ' + (t.name || '?') + ' (' + grp.join(', ') + ')');
    });
  });
  if (fkLines.length) lines.push('', 'Foreign Keys:', fkLines.join('\n'));
  if (uqLines.length) lines.push('', 'Unique Constraints:', uqLines.join('\n'));
  return lines.join('\n');
}
function ddlOf(tables:Table[], modelName:string) {
  const valid = (tables || []).filter(function (t) { return t.name && t.attrs.length; });
  if (!valid.length) return '';
  const header = ['-- SQL DDL generated by NKDB translatER'];
  if (modelName) header.push('-- Model: ' + modelName);
  const stmts = valid.map(function (t) {
    const name = sqlName(t.name), pkCount = t.attrs.filter(function (a) { return a.pk; }).length, lines:string[] = [], fks:string[] = [];
    t.attrs.forEach(function (a) {
      let col = '  ' + a.name + ' ' + ddlType(a);
      if (a.pk && pkCount === 1) col += ' PRIMARY KEY';
      if (a._nn && !(a.pk && pkCount === 1)) col += ' NOT NULL';
      if (a._uniq) col += ' UNIQUE';
      lines.push(col);
    });
    if (pkCount > 1) lines.push('  PRIMARY KEY (' + t.attrs.filter(function (a) { return a.pk; }).map(function (a) { return a.name; }).join(', ') + ')');
    (t._uniqueGroups || []).forEach(function (grp) {
      if (grp && grp.length) lines.push('  UNIQUE (' + grp.join(', ') + ')');
    });
    const seenFkNames:Record<string,number> = {};
    collectTableFkRefs(t).forEach(function (f) {
      const base = 'fk_' + String(t.name).toLowerCase() + '_' + String(f.cols.length > 1 ? f.target : f.cols[0]).toLowerCase();
      seenFkNames[base] = (seenFkNames[base] || 0) + 1;
      const cname = seenFkNames[base] > 1 ? base + '_' + seenFkNames[base] : base;
      fks.push('  CONSTRAINT ' + cname + ' FOREIGN KEY (' + f.cols.join(', ') + ') REFERENCES ' + f.target + ' (' + f.refs.join(', ') + ')');
    });
    if (fks.length) lines.push(...fks);
    return 'CREATE TABLE ' + name + ' (\n' + lines.join(',\n') + '\n);';
  });
  return header.join('\n') + '\n\n' + stmts.join('\n\n');
}
function markdownOf(tables:Table[], modelName:string) {
  const valid = (tables || []).filter(function (t) { return t.name || t.attrs.length; });
  if (!valid.length) return '';
  const out = ['# Relational Schema' + (modelName ? ': ' + modelName : ''), ''];
  const plain = valid.map(function (t) { return (t.name || '?') + ' (' + tableNotationParts(t).join(', ') + ')'; }).join('\n');
  out.push('```text', plain, '```', '');
  valid.forEach(function (t) {
    const attrs = t.attrs || [];
    const pkAttrs = attrs.filter(function (a) { return a.pk; });
    const restAttrs = attrs.filter(function (a) { return !a.pk; });
    const segs:string[] = [];
    if (pkAttrs.length === 1) {
      const p = pkAttrs[0];
      segs.push('<u>' + p.name + '</u><sup>PK' + (p.fk ? ', FK' : '') + '</sup>');
    } else if (pkAttrs.length > 1) {
      const pkList = groupAttrsByFk(pkAttrs).map(function (item) {
        if (item.type === 'fkGroup') {
          return '(<u>' + item.attrs.map(function (a) { return a.name; }).join(', ') + '</u>)<sup>FK</sup>';
        }
        return '<u>' + item.attr.name + '</u>' + (item.attr.fk ? '<sup>FK</sup>' : '');
      }).join(', ');
      segs.push('(' + pkList + ')<sup>PK</sup>');
    }
    groupAttrsByFk(restAttrs).forEach(function (item) {
      if (item.type === 'fkGroup') {
        segs.push('(' + item.attrs.map(function (a) { return a.name; }).join(', ') + ')<sup>FK</sup>');
      } else {
        const a = item.attr;
        segs.push(a.name + (a.fk ? '<sup>FK</sup>' : '') + (a._uniq ? '<sup>UQ</sup>' : ''));
      }
    });
    out.push('- **' + (t.name || '?') + '** (' + segs.join(', ') + ')');
  });
  const fkLines:string[] = [];
  valid.forEach(function (t) {
    collectTableFkRefs(t).forEach(function (f) {
      if (f.cols.length > 1) {
        fkLines.push('- `' + (t.name || '?') + ' (' + f.cols.join(', ') + ')` -> `' + f.target + ' (' + f.refs.join(', ') + ')`');
      } else {
        fkLines.push('- `' + (t.name || '?') + '.' + f.cols[0] + '` -> `' + f.target + '.' + f.refs[0] + '`');
      }
    });
  });
  if (fkLines.length) out.push('', '## Foreign Keys', '', fkLines.join('\n'));
  if (!__EXAM__ && (window as Window&{DDB?:{sqlUnlocked?:()=>boolean}}).DDB?.sqlUnlocked?.()) {
    const ddl = ddlOf(tables, modelName);
    if (ddl) out.push('', '## SQL DDL', '', '```sql', ddl, '```');
  }
  return out.join('\n');
}
Object.assign(window,{nkSchemaExport:{safeFileBase,sqlName,fkGroupKey,groupAttrsByFk,collectTableFkRefs,tableNotationParts,textOf,markdownOf,
  ...(__EXAM__?{}:{ddlType,ddlOf,schemaTextOf,schemaSqlOf})}})
export {}
