import {fields} from './field-tree'
import type {Model,Entity,Field,Relation,FK,Issue,Target} from './er-types'
declare const DDB:import('./core').Core
type Column={
  name:string,type:string,nn?:boolean,pk?:boolean,uniq?:boolean,note?:string,
  fk?:{table:string,column:string,group:string}|null
}
type Table={
  name:string,sourceLabel:string,columns:Column[],uniqueGroups:(string|Column)[][],entityId?:string,
  _fkPk?:{targetEntityId:string,relId:string,refName:string,refType:string}[]
}
type Reference={fk:FK,target:Entity,ref:Field,rel:Relation}
type Flags=Record<string,boolean>
const util = DDB.util;
const ident = util.ident;

/* ---------------- 类型推断 ---------------- */
function guessType(name:string) {
  const n = String(name || '').toLowerCase().replace(/\s+/g, '');
  if (/^(id|.*_id|code|.*code|number|count|qty|quantity|age|credits?|year|score|rank|level|num|.*_num)$/.test(n)) return 'INT';
  if (/(price|amount|cost|salary|balance|rate|total|fee|grade|weight)/.test(n)) return 'DECIMAL(10,2)';
  if (/(timestamp|_at$|created|updated)/.test(n)) return 'TIMESTAMP';
  if (/(date|birth|day|_on$)/.test(n)) return 'DATE';
  if (/(^(is|has|can|should)_|flag|^(active|enabled|deleted|valid|available))/.test(n)) return 'BOOLEAN';
  if (/(email|name|title|address|city|street|phone|description|note|comment|content|text|summary|url|path)/.test(n)) return 'VARCHAR(255)';
  if (/(credits|credit)/.test(n)) return 'INT';
  return 'VARCHAR(255)';
}
function inferType(name:string, type?:string) {
  if (type && type !== 'AUTO') return type;
  return guessType(name);
}

/* ---------------- 通用查找 ---------------- */
// Index for exactly one synchronous analysis. No references survive an edit
// or restore, including restores that reuse IDs with different object identities.
function analyze(source:Model){
  const entities=new Map<string,Entity>()
  const rels=new Map<string,Relation>()
  for(const e of source.entities)if(!entities.has(e.id))entities.set(e.id,e)
  for(const r of source.relationships)if(!rels.has(r.id))rels.set(r.id,r)
  function getEntity(id:string){return entities.get(id)}
  function getRel(id:string){return rels.get(id)}
  const parents=parentMap(source)
  function parentMap(model:Model) {
    const map:Record<string,string> = Object.create(null);
    model.isas.forEach(function (isa) {
      if (!isa.parentId) return;
      isa.childIds.forEach(function (cid) {
        if (!map[cid]) map[cid] = isa.parentId!;
      });
    });
    return map;
  }
  function findAttrById(ent:Entity, attrId:string) {
    if (!ent) return null;
    for (let i = 0; i < (ent.attributes || []).length; i += 1) {
      const a = ent.attributes[i];
      if (a.id === attrId) return a;
      const kids = fields(a.children || []);
      for (let j = 0; j < kids.length; j += 1) {
        if (kids[j].id === attrId) return kids[j];
      }
    }
    return null;
  }
  function entityKeyAttrs(ent:Entity) {
    const out:Field[] = [];
    (ent.attributes || []).forEach(function (a) {
      if (a.multi) return;
      if (a.composite || (a.children && a.children.length)) {
        fields(a.children || []).forEach(function (c) {
          if (c.key && !c.multi) out.push(c);
        });
      } else if (a.key) {
        out.push(a);
      }
    });
    return out;
  }
  function entityDepth(model:Model, id:string, seen:Flags=Object.create(null)):number {
    seen = seen || {};
    if (seen[id]) return 0;
    seen[id] = true;
    const pm = parents;
    const pid = pm[id];
    if (!pid || !getEntity(pid)) return 0;
    return 1 + entityDepth(model, pid, seen);
  }
  function weakDependsOn(model:Model, ownerId:string, targetId:string, seen:Flags):boolean {
    seen = seen || {};
    if (!ownerId || seen[ownerId]) return false;
    if (ownerId === targetId) return true;
    seen[ownerId] = true;
    const owner = getEntity(ownerId);
    if (!owner || !owner.weak) return false;
    for (let i = 0; i < model.relationships.length; i += 1) {
      const rel = model.relationships[i];
      const mine = rel.participants.find(function (p) { return p.entityId === owner.id; });
      if (!mine || mine.max !== '1') continue;
      const others = rel.participants.filter(function (p) { return p.entityId !== owner.id; });
      if (others.length !== 1) continue;
      if (weakDependsOn(model, others[0].entityId, targetId, seen)) return true;
    }
    return false;
  }
  /** 找出弱实体的标识关系（优先 (1,1) 关系，支持弱实体链，回退可选 (0,1)） */
  function findOwner(model:Model, ent:Entity) {
    let fallback = null;
    for (let i = 0; i < model.relationships.length; i += 1) {
      const rel = model.relationships[i];
      const mine = rel.participants.find(function (p) { return p.entityId === ent.id; });
      if (!mine || mine.max !== '1') continue;
      const others = rel.participants.filter(function (p) { return p.entityId !== ent.id; });
      if (others.length !== 1) continue;
      const owner = getEntity(others[0].entityId);
      if (!owner || owner.id === ent.id) continue;
      if (weakDependsOn(model, owner.id, ent.id, {})) continue;
      if (mine.min === 1) return { rel: rel, owner: owner, partialMin: false };
      if (!fallback) fallback = { rel: rel, owner: owner, partialMin: true };
    }
    return fallback;
  }
  function weakDepth(model:Model, id:string, seen:Flags=Object.create(null)):number {
    seen = seen || {};
    if (seen[id]) return 0;
    seen[id] = true;
    const ent = getEntity(id);
    if (!ent || !ent.weak) return 0;
    const ow = findOwner(model, ent);
    if (!ow || !ow.owner) return 1;
    return 1 + weakDepth(model, ow.owner.id, seen);
  }

  /** 生成当前界面语言的一句话（检查提示/重构笔记用，避免碎片翻译） */
  function tr(zh:string, en:string, it:string) {
    const l = (document.documentElement.lang || 'zh').slice(0, 2);
    if (l === 'en') return en;
    if (l === 'it') return it;
    return zh;
  }

  /** 有效外键：引用的实体/属性存在且是被引用实体的主键，关系存在且包含双方 */
  function validFks(ent:Entity) {
    const out:Reference[] = [];
    (ent.fks || []).forEach(function (f) {
      const target = getEntity(f.refEntityId);
      if (!target) return;
      const ref = findAttrById(target, f.refAttrId);
      if (!ref || !ref.key || ref.multi) return;
      const rel = getRel(f.relId);
      if (!rel) return;
      const hasSelf = rel.participants.some(function (p) { return p.entityId === ent.id; });
      const hasTarget = rel.participants.some(function (p) { return p.entityId === target.id; });
      if (!hasSelf || !hasTarget) return;
      out.push({ fk: f, target: target, ref: ref, rel: rel });
    });
    return out;
  }
  function fkIsIdentifying(fk:FK, hasOwnKey:boolean) {
    if (!fk) return false;
    if (typeof fk.inPk === 'boolean') return fk.inPk;
    return !hasOwnKey;
  }

  /* ---------------- 检查 ---------------- */
  function checks(model:Model) {
    const out:Issue[] = [];
    const err = function (msg:string, target?:Target, fix?:string) { out.push({fix, level: 'err', msg: msg, target: target }); };
    const warn = function (msg:string, target?:Target, fix?:string) { out.push({fix, level: 'warn', msg: msg, target: target }); };
    const info = function (msg:string, target?:Target, fix?:string) { out.push({fix, level: 'info', msg: msg, target: target }); };
    const pm = parents;
    const seenNames:Record<string,boolean> = Object.create(null);
    const seenTableNames:Record<string,boolean> = Object.create(null);

    if (!model.entities.length && !model.relationships.length) {
      info('模型还是空的，先从添加实体开始。');
      return out;
    }

    const participants=new Set<string>()
    for(const rel of model.relationships)for(const end of rel.participants)participants.add(end.entityId)
    const rename=tr('同一层级的属性需要不同的名称，以便生成独立的列。','Give each field a distinct name so it maps to its own column.','Usa nomi distinti per ottenere colonne separate.')
    model.entities.forEach(function (ent) {
      const label = ent.name || '（未命名实体）';
      const target = { ntype: 'entity', id: ent.id };
      if (!ent.name || !ent.name.trim()) err('存在未命名的实体。', target);
      const lower = (ent.name || '').trim().toLowerCase();
      if (lower) {
        if (seenNames[lower]) err('实体名称重复：「' + ent.name + '」。', target);
        seenNames[lower] = true;
        if (seenTableNames[ident(ent.name).toLowerCase()]) warn('实体名称「' + ent.name + '」与其他元素生成同名的表。', target);
        seenTableNames[ident(ent.name).toLowerCase()] = true;
      }
      if (!ent.attributes.length) warn('实体「' + label + '」没有任何属性。', target);
      const attrNames:Record<string,boolean> = Object.create(null);
      ent.attributes.forEach(function (a) {
        const al = (a.name || '').trim().toLowerCase();
        if (!al) warn('实体「' + label + '」存在未命名的属性。', {...target,attrId:a.id},rename);
        else if (attrNames[al]) err('实体「' + label + '」中属性名重复：「' + a.name + '」。', {...target,attrId:a.id},rename);
        else attrNames[al] = true;
      });
      const keyAttrs = entityKeyAttrs(ent);
      const extFks = validFks(ent);
      extFks.forEach(function (x) {
        if (x.rel.participants.length !== 2) return;
        const mine = x.rel.participants.find(function (p) { return p.entityId === ent.id; });
        const theirs = x.rel.participants.find(function (p) { return p.entityId === x.target.id; });
        if (mine && theirs && mine.max === 'N' && theirs.max === '1') {
          warn('实体「' + label + '」上的外键「' + x.target.name + '.' + x.ref.name + '」方向有误：在 1:N 关系「' + x.rel.name + '」中，外键应放在最大基数为 1 的一侧。', target);
        }
      });
      if (ent.weak) {
        const ow = findOwner(model, ent);
        if (!ow) {
          err('弱实体「' + label + '」缺少标识关系：应通过最大基数为 1 的关系连接到所有者实体。', target);
        } else if (ow.partialMin) {
          warn('弱实体「' + label + '」的标识关系「' + (ow.rel.name || '（未命名关系）') + '」最小基数为 0，建议改为 (1,1) 以表示必须依附于所有者实体。', target);
        }
        if (!keyAttrs.length) warn('弱实体「' + label + '」没有设置部分键（部分键用于区分同一所有者下的实例）。', target);
      } else if (!pm[ent.id]) {
        const idFks = extFks.filter(function (x) { return fkIsIdentifying(x.fk, keyAttrs.length > 0); });
        if (!keyAttrs.length) {
          if (idFks.length || extFks.length) {
            const names = (idFks.length ? idFks : extFks).map(function (x) { return x.target.name + '.' + x.ref.name; }).join(', ');
            info(tr(
              '实体「' + label + '」没有自有主键属性，主键由外键（' + names + '）充当。',
              'Entity "' + label + '" has no key attribute of its own; its foreign key (' + names + ') acts as the primary key.',
              'L’entità "' + label + '" non ha attributi chiave propri; la chiave (' + names + ') identifica l’entità.'
            ), target);
          } else {
            err('实体「' + label + '」缺少主键（请勾选一个属性为「主键」）。', target,tr('选择能唯一标识每条记录的属性。','Choose a field that uniquely identifies each row.','Scegli un attributo che identifichi univocamente ogni riga.'));
          }
        } else if (keyAttrs.length + idFks.length > 1) {
          const allNames = keyAttrs.map(function (a) { return a.name; })
            .concat(idFks.map(function (x) { return x.target.name + '.' + x.ref.name; }));
          info('实体「' + label + '」使用复合主键（' + allNames.join(', ') + '）。', target);
        }
      }
      ent.attributes.forEach(function (a) {
        if (a.multi) info('多值属性「' + label + '.' + a.name + '」在重构时会生成独立的表。', {...target,attrId:a.id});
        if (a.composite) info('复合属性「' + label + '.' + a.name + '」在重构时会展开为多列。', {...target,attrId:a.id});
        if (a.multi && a.composite) warn('属性「' + label + '.' + a.name + '」同时标记为多值与复合，重构时按多值处理。', {...target,attrId:a.id});
      });
      if (!participants.has(ent.id) && ent.attributes.length > 1) {
        info('实体「' + label + '」没有参与任何关系，将成为独立的一张表。', target);
      }
    });

    model.relationships.forEach(function (rel) {
      const label = rel.name || '（未命名关系）';
      const target = { ntype: 'relationship', id: rel.id };
      if (!rel.name || !rel.name.trim()) err('存在未命名的关系。', target);
      if (!rel.participants.length) {
        err('关系「' + label + '」没有任何参与实体。', target);
        return;
      }
      if (rel.participants.length === 1) info('关系「' + label + '」是一元关系（只有一个参与端）。', target);
      const ids:Record<string,boolean> = Object.create(null);
      rel.participants.forEach(function (p) {
        const ent = getEntity(p.entityId);
        if (!ent) { err('关系「' + label + '」引用了不存在的实体。', {...target,participantId:p.id},tr('移除失效端点，重新连接实体。','Remove the missing endpoint and reconnect the entity.','Rimuovi il riferimento mancante e ricollega l’entità.')); return; }
        if (ids[p.entityId] && !p.role) {
          warn('关系「' + label + '」两次连接实体「' + ent.name + '」但没有设置角色名，语义会不明确。', {...target,participantId:p.id},tr('为两端指定不同角色，例如主管和下属。','Name each end, for example manager and employee.','Distingui i ruoli, ad esempio responsabile e dipendente.'));
        }
        ids[p.entityId] = true;
      });
      const seenAttr:Record<string,boolean> = Object.create(null);
      rel.attributes.forEach(function (a) {
        const al = (a.name || '').trim().toLowerCase();
        if (!al) warn('关系「' + label + '」存在未命名的属性。', {...target,attrId:a.id},rename);
        else if (seenAttr[al]) err('关系「' + label + '」中属性名重复：「' + a.name + '」。', {...target,attrId:a.id},rename);
        else seenAttr[al] = true;
      });
      if (rel.participants.length === 2) {
        const m1 = rel.participants[0].max, m2 = rel.participants[1].max;
        const e1 = getEntity(rel.participants[0].entityId);
        const e2 = getEntity(rel.participants[1].entityId);
        if (e1 && e2 && e1.id === e2.id && m1 === '1' && m2 === '1') {
          info('关系「' + label + '」是自反 1:1 关系。', target);
        }
        if (m1 === '1' && m2 === '1' && rel.participants[0].min === 0 && rel.participants[1].min === 0) {
          info('关系「' + label + '」是可选 1:1 关系，生成的外键允许为空。', target);
        }
        if (m1 === 'N' && m2 === 'N' && rel.attributes.length) {
          info('关系「' + label + '」是 N:M 且有属性，属性会放入新建的关联表。', target);
        }
      }
      if (rel.participants.length > 2) {
        info('关系「' + label + '」是 ' + rel.participants.length + ' 元关系，将生成独立的关联表。', target);
      }
    });

    model.isas.forEach(function (isa) {
      const target = { ntype: 'isa', id: isa.id };
      if (!isa.parentId) { err('ISA 泛化没有设置父实体。', target); return; }
      if (!getEntity(isa.parentId)) { err('ISA 泛化的父实体不存在。', target); return; }
      if (!isa.childIds.length) { warn('ISA 泛化没有子实体。', target); return; }
      isa.childIds.forEach(function (cid) {
        const child = getEntity(cid);
        if (!child) { err('ISA 泛化引用了不存在的子实体。', target); return; }
        if (child.id === isa.parentId) err('ISA 泛化的父实体不能同时是子实体。', target);
        if (!child.attributes.length) info('ISA 子实体「' + child.name + '」没有自己的属性，生成的表只有继承的主键。', target);
      });
    });

    return out;
  }

  /* ---------------- 重构为关系模式 ---------------- */
  function build(model:Model) {
    const notes:string[] = [];
    const warnings:string[] = [];
    const tables:Table[] = [];
    const tableByEntity:Record<string,Table> = Object.create(null);
    const identifyingRels:Record<string,boolean> = Object.create(null);
    const usedNames:Record<string,boolean> = Object.create(null);

    function claimTableName(base:string) {
      let name = ident(base);
      if (!usedNames[name.toLowerCase()]) { usedNames[name.toLowerCase()] = true; return name; }
      let i = 2;
      while (usedNames[(name + '_' + i).toLowerCase()]) i += 1;
      const out = name + '_' + i;
      usedNames[out.toLowerCase()] = true;
      return out;
    }
    function dedupe(table:Table) {
      const seen:Record<string,boolean> = Object.create(null);
      const renamed:Record<string,string> = Object.create(null);
      table.columns.forEach(function (c) {
        const oldName = c.name;
        let name = oldName; let i = 2;
        while (seen[name.toLowerCase()]) { name = oldName + '_' + i; i += 1; }
        seen[name.toLowerCase()] = true;
        if (name !== oldName) renamed[oldName] = renamed[oldName] || name;
        c.name = name;
      });
      if (Array.isArray(table.uniqueGroups)) {
        table.uniqueGroups = table.uniqueGroups.map(function (grp) {
          return grp.map(function (item) {
            return (item && typeof item === 'object') ? item.name : (renamed[item] || item);
          });
        });
      }
      // 主键列排前面
      table.columns.sort(function (a, b) {
        const ap = a.pk ? 1 : 0, bp = b.pk ? 1 : 0;
        if (ap !== bp) return bp - ap;
        const af = a.fk ? 1 : 0, bf = b.fk ? 1 : 0;
        return bf - af;
      });
      table.columns.forEach(function (c) { if (c.pk) { c.nn = true; } });
    }

    /** 实体自身属性（不含多值），复合属性展开 */
    function entityColumns(ent:Entity) {
      const cols:{name:string,type:string,key:boolean,fromComposite?:string,note:string}[] = [];
      ent.attributes.forEach(function (a) {
        if (a.multi) return;
        const optNote = (!a.nocard && !a.multi && a.min === 0) ? '可选 (0,1)' : '';
        if (a.composite) {
          function flatten(c:Field,path:string){
            const name=path+'_'+c.name
            if(c.children?.length){
              for(const child of c.children)flatten(child,name)
            }else cols.push({name:ident(name),type:inferType(c.name,c.type),key:!!c.key,fromComposite:a.name,note:optNote})
          }
          for(const child of a.children||[])flatten(child,a.name)
          if (!(a.children || []).length) {
            warnings.push('复合属性「' + ent.name + '.' + a.name + '」没有子属性，已忽略。');
          }
        } else {
          cols.push({ name: ident(a.name), type: inferType(a.name, a.type), key: !!a.key, note: optNote });
        }
      });
      return cols;
    }

    function addColumn(table:Table, col:Column) {
      const rec = {
        name: ident(col.name), type: col.type || 'VARCHAR(255)',
        pk: !!col.pk, nn: !!col.nn, uniq: !!col.uniq,
        fk: col.fk || null, note: col.note || ''
      };
      table.columns.push(rec);
      return rec;
    }
    function addRelAttributes(table:Table, rel:Relation) {
      rel.attributes.forEach(function (a) {
        if (a.multi) {
          addColumn(table, { name: a.name, type: 'TEXT', fk: null });
          notes.push('关系「' + rel.name + '」的多值属性「' + a.name + '」以 TEXT 存储。');
          return;
        }
        if (a.composite) {
          (a.children || []).forEach(function (c) {
            addColumn(table, { name: ident(a.name + '_' + c.name), type: inferType(c.name, c.type) });
          });
          return;
        }
        addColumn(table, { name: a.name, type: inferType(a.name, a.type) });
      });
    }
    function pkColumnsOf(table:Table) { return table.columns.filter(function (c) { return c.pk; }); }

    /* ---- 1. 按父实体与所有者深度排序，逐个实体建表 ---- */
    const pm = parents;
    const notedIsaConstraints:Record<string,boolean> = Object.create(null);
    const entities = model.entities.slice().sort(function (a, b) {
      const da = entityDepth(model, a.id) + weakDepth(model, a.id);
      const db = entityDepth(model, b.id) + weakDepth(model, b.id);
      if (da !== db) return da - db;
      if (a.weak !== b.weak) return a.weak ? 1 : -1;
      return 0;
    });

    entities.forEach(function (ent) {
      const table:Table = {
        name: claimTableName(ent.name),
        sourceLabel: ent.weak ? '弱实体' : '实体',
        columns: [], uniqueGroups: [], entityId: ent.id
      };
      const cols = entityColumns(ent);
      const parentId = pm[ent.id];
      const parent = parentId ? getEntity(parentId) : null;
      let pkSet = false;

      if (ent.weak) {
        const ow = findOwner(model, ent);
        if (ow && tableByEntity[ow.owner.id]) {
          const ot = tableByEntity[ow.owner.id];
          const fks = pkColumnsOf(ot);
          if (!fks.length) warnings.push('所有者实体「' + ow.owner.name + '」没有主键，弱实体「' + ent.name + '」无法继承主键。');
          fks.forEach(function (pc) {
            addColumn(table, {
              name: util.lowerFirst(ot.name) + '_' + pc.name, type: pc.type, pk: true, nn: true,
              fk: { table: ot.name, column: pc.name, group: 'weak:' + ow.rel.id + ':' + ot.name }, note: '标识关系'
            });
          });
          const partials = cols.filter(function (c) { return c.key; });
          partials.forEach(function (c) { addColumn(table, { name: c.name, type: c.type, pk: true, nn: true, note: '部分键' }); });
          identifierRelsNote(identifyingRels, ow.rel.id);
          notes.push('弱实体「' + ent.name + '」：主键 = 所有者「' + ow.owner.name + '」主键 + 部分键（' +
            (partials.length ? partials.map(function (c) { return c.name; }).join(', ') : '无') + '）。');
          pkSet = true;
        } else {
          warnings.push('弱实体「' + ent.name + '」没有找到标识关系，将使用代理主键。');
        }
      } else if (parent && tableByEntity[parent.id]) {
        const pt = tableByEntity[parent.id];
        const fks = pkColumnsOf(pt);
        fks.forEach(function (pc) {
          addColumn(table, {
            name: pc.name, type: pc.type, pk: true, nn: true,
            fk: { table: pt.name, column: pc.name, group: 'isa:' + parent.id + ':' + pt.name }, note: '继承自 ' + parent.name
          });
        });
        if (fks.length) {
          pkSet = true;
          notes.push('ISA：子实体「' + ent.name + '」继承父实体「' + parent.name + '」的主键作为自身主键（一表一类的映射）。');
          const isaObj = model.isas.find(function (i) { return i.parentId === parent.id && (i.childIds || []).indexOf(ent.id) >= 0; });
          if (isaObj && !notedIsaConstraints[isaObj.id]) {
            notedIsaConstraints[isaObj.id] = true;
            const tot = isaObj.totality || 't';
            const exc = isaObj.exclusivity || 'e';
            const code = tot + ',' + exc;
            const descZh = code === 't,e' ? '每个父实体实例必须且只能属于一个子实体，也可选择将父实体属性下沉到各子表。'
              : (code === 't,o' ? '每个父实体实例至少属于一个子实体，可同时属于多个子实体。'
                : (code === 'p,e' ? '父实体实例最多属于一个子实体，允许不对应任何子实体。'
                  : '父实体实例可属于零个、一个或多个子实体。'));
            const descEn = code === 't,e' ? 'every parent instance belongs to exactly one child (can alternatively fold parent attributes into child tables).'
              : (code === 't,o' ? 'every parent instance belongs to at least one child and may belong to multiple.'
                : (code === 'p,e' ? 'a parent instance belongs to at most one child.'
                  : 'a parent instance may belong to zero, one, or multiple children.'));
            const descIt = code === 't,e' ? 'ogni istanza padre appartiene esattamente a una figlia (in alternativa si possono accorpare gli attributi del padre nelle figlie).'
              : (code === 't,o' ? 'ogni istanza padre appartiene ad almeno una figlia, anche a più di una.'
                : (code === 'p,e' ? 'un’istanza padre appartiene al massimo a una figlia.'
                  : 'un’istanza padre può appartenere a zero, una o più figlie.'));
            notes.push(tr(
              'ISA 约束 (' + code + ')「' + parent.name + '」：' + descZh,
              'ISA (' + code + ') "' + parent.name + '": ' + descEn,
              'ISA (' + code + ') "' + parent.name + '": ' + descIt
            ));
          }
        }
      }

      if (!pkSet) {
        const keyCols = cols.filter(function (c) { return c.key; });
        const extFks = validFks(ent);
        const idFks = extFks.filter(function (x) { return fkIsIdentifying(x.fk, keyCols.length > 0); });
        if (keyCols.length) {
          keyCols.forEach(function (c) { addColumn(table, { name: c.name, type: c.type, pk: true, nn: true }); });
          if (idFks.length) {
            table._fkPk = idFks.map(function (x) {
              return { targetEntityId: x.target.id, relId: x.rel.id, refName: x.ref.name, refType: inferType(x.ref.name, x.ref.type) };
            });
          } else if (keyCols.length > 1) {
            notes.push('实体「' + ent.name + '」使用复合主键：' + keyCols.map(function (c) { return c.name; }).join(', ') + '。');
          }
        } else {
          const pickedFks = idFks.length ? idFks : extFks;
          if (pickedFks.length) {
            table._fkPk = pickedFks.map(function (x) {
              return { targetEntityId: x.target.id, relId: x.rel.id, refName: x.ref.name, refType: inferType(x.ref.name, x.ref.type) };
            });
          } else {
            addColumn(table, { name: 'id', type: 'INT', pk: true, nn: true });
            warnings.push('实体「' + ent.name + '」没有主键，已生成代理主键 id。');
            notes.push('实体「' + ent.name + '」缺少主键，使用代理键 id。');
          }
        }
        cols.forEach(function (c) {
          if (c.key) return;
          addColumn(table, { name: c.name, type: c.type });
        });
      } else {
        // 已有主键（弱实体 / 子实体）：其余属性全部作为普通列
        cols.forEach(function (c) {
          if (ent.weak && c.key) return;
          if (parent && !ent.weak) {
            addColumn(table, { name: c.name, type: c.type, uniq: !!c.key });
            if (c.key) notes.push('ISA 子实体「' + ent.name + '」的原主键「' + c.name + '」改为唯一约束。');
          } else {
            addColumn(table, { name: c.name, type: c.type });
          }
        });
      }

      dedupe(table);
      tables.push(table);
      tableByEntity[ent.id] = table;
    });

    /* ---- 2. 多值属性 -> 独立表 ---- */
    model.entities.forEach(function (ent) {
      const et = tableByEntity[ent.id];
      ent.attributes.forEach(function (a) {
        if (!a.multi) return;
        const minReq = a.min === 1 ? '（min=1，至少需要一个值）' : '';
        if (a.composite && a.children?.length) {
          const mt:Table = { name: claimTableName(ent.name + '_' + a.name), sourceLabel: '多值复合属性', columns: [], uniqueGroups: [], entityId: ent.id };
          const fks = et ? pkColumnsOf(et) : [];
          fks.forEach(function (pc) {
            addColumn(mt, { name: util.lowerFirst(et.name) + '_' + pc.name, type: pc.type, pk: true, nn: true, fk: { table: et.name, column: pc.name, group: 'mv:' + a.id + ':' + et.name } });
          });
          a.children.forEach(function (c) {
            addColumn(mt, { name: c.name, type: inferType(c.name, c.type), pk: true, nn: true });
          });
          dedupe(mt);
          tables.push(mt);
          notes.push('多值复合属性「' + ent.name + '.' + a.name + '」生成独立表 ' + mt.name + minReq + '。');
          return;
        }
        const mt:Table = { name: claimTableName(ent.name + '_' + a.name), sourceLabel: '多值属性', columns: [], uniqueGroups: [], entityId: ent.id };
        const fks = et ? pkColumnsOf(et) : [];
        if (et) {
          fks.forEach(function (pc) {
            addColumn(mt, { name: util.lowerFirst(et.name) + '_' + pc.name, type: pc.type, pk: true, nn: true, fk: { table: et.name, column: pc.name, group: 'mv:' + a.id + ':' + et.name } });
          });
        }
        addColumn(mt, { name: 'value', type: inferType(a.name, a.type), pk: true, nn: true });
        dedupe(mt);
        tables.push(mt);
        notes.push('多值属性「' + ent.name + '.' + a.name + '」生成独立表 ' + mt.name + '（主键 = 实体主键 + value）' + minReq + '。');
      });
    });

    /* ---- 3. 关系 -> 外键 / 关联表 ---- */
    model.relationships.forEach(function (rel) {
      if (identifyingRels[rel.id]) {
        const weakPart = rel.participants.map(function (p) { return getEntity(p.entityId); })
          .find(function (e) { return e && e.weak; });
        const target = weakPart ? tableByEntity[weakPart.id] : null;
        if (weakPart && target && rel.attributes.length) {
          addRelAttributes(target, rel);
          notes.push('标识关系「' + rel.name + '」的属性合并到弱实体「' + weakPart.name + '」的表中。');
        }
        if(target)dedupe(target);
        return;
      }
      type Side={p:Relation["participants"][number],ent:Entity,table:Table}
      const parts = rel.participants.map(function (p) {
        const ent = getEntity(p.entityId);
        return { p: p, ent: ent, table: ent ? tableByEntity[ent.id] : null };
      }).filter((x):x is Side=>!!x.ent&&!!x.table);
      if (!parts.length) { warnings.push('关系「' + rel.name + '」没有有效参与实体，已跳过。'); return; }
      if (parts.length !== rel.participants.length) warnings.push('关系「' + rel.name + '」有参与实体不存在，已跳过缺失的部分。');

      if (parts.length === 1) {
        const a = parts[0];
        if (a.p.max === '1') {
          const fks = pkColumnsOf(a.table);
          if (!fks.length) { warnings.push('关系「' + rel.name + '」无法生成外键（目标表没有主键）。'); return; }
          const prefix = (a.p.role && a.p.role.trim()) ? ident(a.p.role) : util.lowerFirst(a.table.name);
          const grp = 'rel:' + rel.id + ':' + a.p.id + ':' + a.table.name;
          fks.forEach(function (pc) {
            addColumn(a.table, {
              name: prefix + '_' + pc.name, type: pc.type,
              nn: a.p.min === 1, fk: { table: a.table.name, column: pc.name, group: grp }, note: '一元关系 ' + rel.name
            });
          });
          addRelAttributes(a.table, rel);
          dedupe(a.table);
          notes.push('一元关系「' + rel.name + '」：在 ' + a.table.name + ' 中增加自引用外键。');
        } else {
          const jt:Table = { name: claimTableName(rel.name), sourceLabel: '一元关系 ' + rel.name, columns: [], uniqueGroups: [] };
          const fks = pkColumnsOf(a.table);
          if (!fks.length) { warnings.push('关系「' + rel.name + '」无法生成关联表（目标表没有主键）。'); return; }
          const prefix = util.lowerFirst(a.table.name);
          const grp1 = 'rel:' + rel.id + ':u1:' + a.table.name;
          const grp2 = 'rel:' + rel.id + ':u2:' + a.table.name;
          fks.forEach(function (pc) {
            addColumn(jt, { name: prefix + '_1_' + pc.name, type: pc.type, pk: true, nn: true, fk: { table: a.table.name, column: pc.name, group: grp1 } });
            addColumn(jt, { name: prefix + '_2_' + pc.name, type: pc.type, pk: true, nn: true, fk: { table: a.table.name, column: pc.name, group: grp2 } });
          });
          addRelAttributes(jt, rel);
          dedupe(jt);
          tables.push(jt);
          notes.push('一元 N 关系「' + rel.name + '」：生成关联表 ' + jt.name + '。');
        }
        return;
      }

      if (parts.length === 2) {
        const A = parts[0], B = parts[1];
        const fkName = function (tbl:Table, pc:Column) { return util.lowerFirst(tbl.name) + '_' + pc.name; };
        const fkColName = function (side:Side, otherSide:Side, pc:Column, fallbackSuffix:string) {
          if (otherSide.p.role && otherSide.p.role.trim()) {
            return ident(otherSide.p.role) + '_' + pc.name;
          }
          if (side && otherSide && side.ent.id === otherSide.ent.id) {
            return ident(rel.name || otherSide.table.name) + (fallbackSuffix || '') + '_' + pc.name;
          }
          return fkName(otherSide.table, pc);
        };
        if (A.p.max === '1' && B.p.max === '1') {
          // 1:1：外键放在完全参与（min=1）的一侧
          let holder = A, other = B;
          if (A.p.min === 1 && B.p.min !== 1) { holder = A; other = B; }
          else if (B.p.min === 1 && A.p.min !== 1) { holder = B; other = A; }
          const otherPk = pkColumnsOf(other.table);
          if (!otherPk.length) { warnings.push('关系「' + rel.name + '」无法生成外键（' + other.table.name + ' 没有主键）。'); return; }
          const singleUq = otherPk.length === 1;
          const uqGroup:Column[] = [];
          const grp = 'rel:' + rel.id + ':' + other.p.id + ':' + other.table.name;
          otherPk.forEach(function (pc) {
            const colRec = addColumn(holder.table, {
              name: fkColName(holder, other, pc, ''), type: pc.type, nn: holder.p.min === 1,
              uniq: singleUq, fk: { table: other.table.name, column: pc.name, group: grp }, note: '1:1 ' + rel.name
            });
            if (!singleUq) uqGroup.push(colRec);
          });
          if (!singleUq && uqGroup.length > 1) {
            holder.table.uniqueGroups = holder.table.uniqueGroups || [];
            holder.table.uniqueGroups.push(uqGroup);
          }
          addRelAttributes(holder.table, rel);
          dedupe(holder.table);
          notes.push('1:1 关系「' + rel.name + '」：外键放在 ' + holder.table.name + ' 中并加唯一约束，引用 ' + other.table.name + '。');
          return;
        }
        if (A.p.max === 'N' && B.p.max === 'N') {
          const jt:Table = { name: claimTableName(rel.name), sourceLabel: 'N:M 关系 ' + rel.name, columns: [], uniqueGroups: [] };
          const isRecursive = A.ent.id === B.ent.id;
          [A, B].forEach(function (side, idx) {
            const pk = pkColumnsOf(side.table);
            if (!pk.length) { warnings.push('关系「' + rel.name + '」无法生成关联表（' + side.table.name + ' 没有主键）。'); return; }
            const grp = 'rel:' + rel.id + ':' + side.p.id + ':' + side.table.name;
            pk.forEach(function (pc) {
              let colName;
              if (side.p.role && side.p.role.trim()) colName = ident(side.p.role) + '_' + pc.name;
              else if (isRecursive) colName = util.lowerFirst(side.table.name) + '_' + (idx + 1) + '_' + pc.name;
              else colName = fkName(side.table, pc);
              addColumn(jt, {
                name: colName, type: pc.type, pk: true, nn: true,
                fk: { table: side.table.name, column: pc.name, group: grp }
              });
            });
          });
          addRelAttributes(jt, rel);
          dedupe(jt);
          tables.push(jt);
          notes.push('N:M 关系「' + rel.name + '」：生成关联表 ' + jt.name + '，主键由两端外键组成' +
            (rel.attributes.length ? '，关系属性作为表的列' : '') + '。');
          return;
        }
        // 1:N：外键放在最大基数为 1 的一侧
        const one = A.p.max === '1' ? A : B;
        const many = one === A ? B : A;
        const manyPk = pkColumnsOf(many.table);
        if (!manyPk.length) { warnings.push('关系「' + rel.name + '」无法生成外键（' + many.table.name + ' 没有主键）。'); return; }
        const grp = 'rel:' + rel.id + ':' + many.p.id + ':' + many.table.name;
        manyPk.forEach(function (pc) {
          addColumn(one.table, {
            name: fkColName(one, many, pc, ''), type: pc.type, nn: one.p.min === 1,
            fk: { table: many.table.name, column: pc.name, group: grp }, note: '1:N ' + rel.name
          });
        });
        addRelAttributes(one.table, rel);
        dedupe(one.table);
        notes.push('1:N 关系「' + rel.name + '」：外键放在「' + one.ent.name + '」（最大基数为 1 的一侧），引用「' + many.ent.name + '」的主键' +
          (one.p.min === 1 ? '，且为 NOT NULL / ON DELETE CASCADE' : '，允许为空 / ON DELETE SET NULL') + '。');
        return;
      }

      // n 元关系
      const jt:Table = { name: claimTableName(rel.name), sourceLabel: rel.participants.length + ' 元关系 ' + rel.name, columns: [], uniqueGroups: [] };
      const entCounts:Record<string,number> = Object.create(null);
      parts.forEach(function (side) { entCounts[side.ent.id] = (entCounts[side.ent.id] || 0) + 1; });
      const entSeen:Record<string,number> = Object.create(null);
      parts.forEach(function (side) {
        const pk = pkColumnsOf(side.table);
        if (!pk.length) { warnings.push('关系「' + rel.name + '」无法生成关联表（' + side.table.name + ' 没有主键）。'); return; }
        entSeen[side.ent.id] = (entSeen[side.ent.id] || 0) + 1;
        const dup = entCounts[side.ent.id] > 1;
        const grp = 'rel:' + rel.id + ':' + side.p.id + ':' + side.table.name;
        pk.forEach(function (pc) {
          let colName;
          if (side.p.role && side.p.role.trim()) colName = ident(side.p.role) + '_' + pc.name;
          else if (dup) colName = util.lowerFirst(side.table.name) + '_' + entSeen[side.ent.id] + '_' + pc.name;
          else colName = util.lowerFirst(side.table.name) + '_' + pc.name;
          addColumn(jt, {
            name: colName, type: pc.type, pk: true,
            nn: true, fk: { table: side.table.name, column: pc.name, group: grp }
          });
        });
      });
      addRelAttributes(jt, rel);
      dedupe(jt);
      tables.push(jt);
      notes.push(rel.participants.length + ' 元关系「' + rel.name + '」：生成关联表 ' + jt.name + '，包含全部参与实体的外键。');
    });

    /* ---- 3b. 外键充当主键：把声明外键对应的列标记为主键 ---- */
    (function resolveFkPks() {
      const pending = entities.filter(function (e) {
        return tableByEntity[e.id] && tableByEntity[e.id]._fkPk;
      });
      let rounds = 0;
      while (pending.length && rounds < 6) {
        rounds += 1;
        let progressed = false;
        pending.forEach(function (ent) {
          const table = tableByEntity[ent.id];
          if (!table || !table._fkPk) return;
          const wanted:{table:Table,pc:Column}[] = [];
          let unresolved = false;
          table._fkPk.forEach(function (x) {
            const tt = tableByEntity[x.targetEntityId];
            const pcs = tt ? pkColumnsOf(tt) : [];
            if (!pcs.length) unresolved = true;
            pcs.forEach(function (pc) { wanted.push({ table: tt, pc: pc }); });
          });
          if (!wanted.length) {
            if (!unresolved) { delete table._fkPk; }
            return;
          }
          let marked = 0;
          wanted.forEach(function (w) {
            let hit = false;
            table.columns.forEach(function (c) {
              if (c.fk && c.fk.table === w.table.name && c.fk.column === w.pc.name) {
                c.pk = true; c.nn = true; marked += 1; hit = true;
              }
            });
            if (!hit) {
              addColumn(table, {
                name: util.lowerFirst(w.table.name) + '_' + w.pc.name, type: w.pc.type,
                pk: true, nn: true, fk: { table: w.table.name, column: w.pc.name, group: 'fkpk:' + w.table.name }, note: '外键主键'
              });
              marked += 1;
            }
          });
          const fkNames = wanted.map(function (w) { return w.table.name + '.' + w.pc.name; }).join(', ');
          notes.push(tr(
            '实体「' + ent.name + '」的主键由外键充当：' + fkNames + '。',
            'Entity "' + ent.name + '" uses its foreign key as the primary key: ' + fkNames + '.',
            'L’entità "' + ent.name + '" ha come chiave: ' + fkNames + '.'
          ));
          delete table._fkPk;
          dedupe(table);
          progressed = true;
        });
        if (!progressed) break;
      }
      pending.forEach(function (ent) {
        const table = tableByEntity[ent.id];
        if (!table || !table._fkPk) return;
        if (!pkColumnsOf(table).length) {
          addColumn(table, { name: 'id', type: 'INT', pk: true, nn: true });
          warnings.push('实体「' + ent.name + '」的外键主键目标不存在或没有主键，已生成代理主键 id。');
          dedupe(table);
        }
        delete table._fkPk;
      });
    })();

    /* ---- 4. 自检：外键目标是否存在 ---- */
    const tableNames=new Set(tables.map(t=>t.name))
    tables.forEach(function (t) {
      t.columns.forEach(function (c) {
        if (c.fk && !tableNames.has(c.fk.table)) {
          warnings.push('表 ' + t.name + ' 的外键目标 ' + c.fk.table + ' 不存在。');
        }
      });
    });

    return { tables: tables, notes: notes, warnings: warnings };
  }

  function identifierRelsNote(store:Flags, relId:string) {
    store[relId] = true;
  }
  return {checks,build}
}
Object.assign(window,{ERSCHEMA:{
  checks:(model:Model)=>analyze(model).checks(model),
  build:(model:Model)=>analyze(model).build(model),
  inferType,guessType
}})
