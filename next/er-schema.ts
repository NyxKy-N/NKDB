import {derivationError} from './er-derivation'
import {inspectKeys,keyMessage} from './er-identifiers'
import {fields} from './field-tree'
import type {Model,Entity,Field,Relation,FK,Isa,IsaStrategy,IsaStrategyAnalysis,Issue,Target,Translate} from './er-types'
declare const DDB:import('./core').Core
type Source={tool:'er',id:string,name:string,type?:string}
function originOf(item:{id:string,name:string,type?:string}):Source[]{
  return [{tool:'er',id:item.id,name:item.name,...(item.type?{type:item.type}:{})}]
}
type Column={
  sources?:Source[],
  name:string,type:string,nn?:boolean,pk?:boolean,uniq?:boolean,note?:string,
  fk?:{table:string,column:string,group:string}|null
}
type Table={
  sources?:Source[],
  name:string,sourceLabel:string,columns:Column[],uniqueGroups:(string|Column)[][],entityId?:string,
  _fkPk?:{targetEntityId:string,relId:string,refName:string,refType:string}[]
}
type Reference={fk:FK,target:Entity,ref:Field,rel:Relation}
type Flags=Record<string,boolean>
const fallbackUtil={
  ident(s:unknown){
    let v=String(s==null?'':s).trim().replace(/[^\p{L}\p{N}_]+/gu,'_').replace(/^_+|_+$/g,'')
    if(!v)v='unnamed'
    if(/^\d/.test(v))v='x_'+v
    return v
  },
  lowerFirst(s:string){
    if(!s)return s
    const str=String(s)
    if(str===str.toUpperCase())return str.toLowerCase()
    return str
      .replace(/^(\p{Lu}+)(?=\p{Lu}\p{Ll})/u,m=>m.toLowerCase())
      .replace(/^(\p{Lu}+)(?=[_\d-]|$)/u,m=>m.toLowerCase())
      .replace(/^\p{Lu}/u,m=>m.toLowerCase())
  }
}
const util = typeof DDB !== 'undefined' && DDB?.util ? DDB.util : fallbackUtil;
const ident = util.ident;
function isaStrategyOf(isa?:Isa|null):IsaStrategy{
  const s=isa?.strategy
  return s==='single-table'||s==='concrete-subtypes'?s:'parent-child'
}
function defaultLangTr(en:string,it:string,zh:string){
  const l=(typeof document!=='undefined'?document.documentElement?.lang||'zh':'en').slice(0,2)
  if(l==='en')return en
  if(l==='it')return it
  return zh
}

/* ---------------- 类型推断 ---------------- */
function guessType(name:string) {
  const n = String(name || '').toLowerCase().replace(/\s+/g, '');
  if (/(price|amount|cost|salary|balance|rate|total|fee|grade|weight)/.test(n)) return 'DECIMAL(10,2)';
  if (/(timestamp|_at$|created|updated)/.test(n)) return 'TIMESTAMP';
  if (/(date|birth|day|_on$)/.test(n)) return 'DATE';
  if (/(^(is|has|can|should)_|flag|^(active|enabled|deleted|valid|available))/.test(n)) return 'BOOLEAN';
  if (/(email|name|title|address|city|street|phone|description|note|comment|content|text|summary|url|path)/.test(n)) return 'VARCHAR(255)';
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
        const kids = fields(a.children || []).filter(function (c) {
          return !c.children?.length && !c.composite && !c.multi;
        });
        const keyed = kids.filter(function (c) { return !!c.key; });
        if (keyed.length) out.push(...keyed);
        else if (a.key) out.push(...kids.filter(function (c) { return !(c.derived && !c.derived.stored); }));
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
      if (mine.min >= 1) return { rel: rel, owner: owner, partialMin: false };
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
    return defaultLangTr(en, it, zh);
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
    for(const node of [...model.entities,...model.relationships]){
      for(const field of fields(node.attributes)){
        if(!field.derived)continue
        const target={ntype:node.type,id:node.id,attrId:field.id}
        if(!field.derived.expression.trim()||!field.derived.sources.length||derivationError(node.attributes,field,field.derived.sources)){
          err(node.name+'.'+field.name+' · '+tr('派生表达式不完整、来源缺失或存在循环','Incomplete derivation, missing source or cycle','Derivazione incompleta, origine mancante o ciclo'),target)
        }
        if(field.key&&!field.derived.stored)err(node.name+'.'+field.name+' · '+tr('虚拟字段不能作为物理主键','Virtual field cannot be a physical primary key','Un campo virtuale non può essere chiave primaria fisica'),target)
      }
    }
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
      if(ent.candidateKeys?.length)for(const {key,error} of inspectKeys(ent)){
        if(error)err(label+' · '+key.name+' · '+keyMessage(error,(en,it,zh)=>tr(zh,en,it)),target)
      }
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
        if (mine && theirs && (mine.max === 'N'||Number(mine.max)>1) && theirs.max === '1') {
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
      const ids=new Map<string,Set<string>>(), endIds=new Set<string>(), repeated=new Set<string>()
      for(const p of rel.participants){
        if(!p.id||endIds.has(p.id))err(label+' · '+tr('参与端 ID 缺失或重复','Missing or duplicate endpoint ID','ID di partecipazione mancante o duplicato'),target)
        endIds.add(p.id)
        if(ids.has(p.entityId))repeated.add(p.entityId)
        const roles=ids.get(p.entityId)||new Set<string>()
        const role=(p.role||'').trim().toLowerCase()
        if(role&&roles.has(role))warn(label+' · '+tr('角色名称重复','Repeated role','Ruolo ripetuto')+' · '+role,{...target,participantId:p.id})
        roles.add(role)
        ids.set(p.entityId,roles)
      }
      rel.participants.forEach(function (p) {
        const ent = getEntity(p.entityId);
        if (!ent) { err('关系「' + label + '」引用了不存在的实体。', {...target,participantId:p.id},tr('移除失效端点，重新连接实体。','Remove the missing endpoint and reconnect the entity.','Rimuovi il riferimento mancante e ricollega l’entità.')); return; }
        if (repeated.has(p.entityId) && !(p.role||'').trim()) {
          warn('关系「' + label + '」两次连接实体「' + ent.name + '」但没有设置角色名，语义会不明确。', {...target,participantId:p.id},tr('为两端指定不同角色，例如主管和下属。','Name each end, for example manager and employee.','Distingui i ruoli, ad esempio responsabile e dipendente.'));
        }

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
        if (m1 !== '1' && m2 !== '1' && rel.attributes.length) {
          info('关系「' + label + '」是 N:M 且有属性，属性会放入新建的关联表。', target);
        }
      }
      if (rel.participants.length > 2) {
        info('关系「' + label + '」是 ' + rel.participants.length + ' 元关系，将生成独立的关联表。', target);
      }
    });

    const isaParents=new Map<string,string>()
    for(const isa of model.isas)if(isa.parentId)for(const id of isa.childIds){
      if(isaParents.has(id))err(tr('ISA 子实体重复或有多个父实体','Duplicate ISA child or multiple parents','Figlio ISA duplicato o con più genitori'),{ntype:'isa',id:isa.id})
      else isaParents.set(id,isa.parentId)
    }
    const visited=new Set<string>()
    for(const start of isaParents.keys()){
      const path=new Set<string>()
      let cursor:string|undefined=start
      while(cursor&&!visited.has(cursor)){
        if(path.has(cursor)){
          err(tr('ISA 继承循环','ISA inheritance cycle','Ciclo di ereditarietà ISA'),{ntype:'entity',id:cursor})
          break
        }
        path.add(cursor)
        cursor=isaParents.get(cursor)
      }
      for(const id of path)visited.add(id)
    }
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
      const strat = isaStrategyOf(isa);
      if (strat === 'concrete-subtypes') {
        const parent = getEntity(isa.parentId);
        const tot = isa.totality === 'p' ? 'p' : 't';
        const exc = isa.exclusivity === 'o' ? 'o' : 'e';
        if (tot === 'p') {
          err(tr(
            'ISA「' + (parent?.name || isa.name) + '」为部分泛化 (p)，采用「下沉到具体子表」会导致无法存储仅属于父实体的实例。',
            'ISA "' + (parent?.name || isa.name) + '" is partial (p): concrete-subtypes drops the parent table and cannot store parent-only instances.',
            'ISA "' + (parent?.name || isa.name) + '" è parziale (p): la strategia a sottotipi concreti elimina la tabella padre e non può memorizzare istanze solo padre.'
          ), target);
        }
        if (exc === 'o') {
          warn(tr(
            'ISA「' + (parent?.name || isa.name) + '」为重叠泛化 (o)，采用「下沉到具体子表」会在多个子表间重复存储父实体属性。',
            'ISA "' + (parent?.name || isa.name) + '" is overlapping (o): concrete-subtypes duplicates parent attributes across child tables.',
            'ISA "' + (parent?.name || isa.name) + '" è sovrapposta (o): la strategia a sottotipi concreti duplica gli attributi del padre tra le sottotabelle.'
          ), target);
        }
      }
    });

    if (model.constraints?.length) {
      const lookup = new Map<string, { name: string, ntype: string }>();
      model.entities.forEach(e => lookup.set(e.id, { name: e.name, ntype: 'entity' }));
      model.relationships.forEach(r => lookup.set(r.id, { name: r.name, ntype: 'relationship' }));
      model.isas.forEach(i => lookup.set(i.id, { name: i.name || 'ISA', ntype: 'isa' }));
      model.constraints.forEach(c => {
        const firstValid = c.targets.map(id => ({ id, item: lookup.get(id) })).find(x => x.item);
        const target = firstValid?.item ? { ntype: firstValid.item.ntype, id: firstValid.id } : undefined;
        const cname = (c.name || '').trim() || c.kind;
        if (!(c.name || '').trim()) {
          warn(tr('存在未命名的语义约束（' + c.kind + '）。', 'Unnamed semantic constraint (' + c.kind + ').', 'Vincolo semantico senza nome (' + c.kind + ').'), target);
        }
        const missing = c.targets.filter(id => !lookup.has(id));
        if (missing.length) {
          warn(tr('语义约束「' + cname + '」引用了不存在的元素。', 'Semantic constraint "' + cname + '" references missing element(s).', 'Il vincolo semantico "' + cname + '" fa riferimento a elementi mancanti.'), target);
        }
        const validCount = c.targets.length - missing.length;
        const needTwo = ['inclusion', 'exclusion', 'equality', 'xor'].includes(c.kind);
        if ((needTwo && validCount < 2) || (!needTwo && validCount < 1)) {
          warn(tr(
            '语义约束「' + cname + '」(' + c.kind + ') 至少需要 ' + (needTwo ? 2 : 1) + ' 个有效目标元素。',
            'Semantic constraint "' + cname + '" (' + c.kind + ') requires at least ' + (needTwo ? 2 : 1) + ' valid target(s).',
            'Il vincolo semantico "' + cname + '" (' + c.kind + ') richiede almeno ' + (needTwo ? 2 : 1) + ' elementi validi.'
          ), target);
        }
      });
    }

    return out;
  }

  /* ---------------- 重构为关系模式 ---------------- */
  function build(model:Model,linked=false) {
    // Preserve the public 3.x output shape unless a consumer requests provenance.
    const sources=(item:Parameters<typeof originOf>[0])=>linked?originOf(item):undefined
    const notes:string[] = [];
    const warnings:string[] = [];
    const tables:Table[] = [];
    const tableByEntity:Record<string,Table> = Object.create(null);
    const identifyingRels:Record<string,boolean> = Object.create(null);
    const usedNames:Record<string,boolean> = Object.create(null);

    const checkRange=tr('需额外检查基数','Additional cardinality check required','Verifica aggiuntiva della cardinalità')
    for(const node of [...model.entities,...model.relationships]){
      for(const field of fields(node.attributes)){
        const name=node.name+'.'+field.name
        if(field.max!==undefined)notes.push(name+' ('+field.min+','+field.max+') · '+checkRange)
        if(field.derived)notes.push(name+' · '+(field.derived.stored?tr('存储','Stored','Memorizzato'):tr('虚拟','Virtual','Virtuale')))
      }
      if('participants' in node)for(const p of node.participants){
        if(p.min>1||!['1','N'].includes(p.max))notes.push(node.name+' · '+(p.role||getEntity(p.entityId)?.name||p.id)+' ('+p.min+','+p.max+') · '+checkRange)
      }
    }
    const virtual=(f:Field)=>f.derived&&!f.derived.stored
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
      const cols:{id:string,name:string,type:string,key:boolean,fromComposite?:string,note:string}[] = [];
      ent.attributes.forEach(function (a) {
        if (a.multi||virtual(a)) return;
        const optNote = (!a.nocard && !a.multi && a.min === 0) ? '可选 (0,1)' : '';
        if (a.composite || (a.children && a.children.length)) {
          const startIdx = cols.length;
          function flatten(c:Field,path:string){
            if(virtual(c)||c.multi)return
            const name=path+'_'+c.name
            if(c.children?.length){
              for(const child of c.children)flatten(child,name)
            }else if(!c.composite) cols.push({id:c.id,name:ident(name),type:inferType(c.name,c.type),key:!!c.key,fromComposite:a.name,note:optNote})
          }
          for(const child of a.children||[])flatten(child,a.name)
          // Backward compatibility: legacy projects with composite parent key=true and no keyed child
          if (a.key && cols.length > startIdx && !cols.slice(startIdx).some(c => c.key)) {
            for (let i = startIdx; i < cols.length; i += 1) cols[i].key = true;
          }
          if (!(a.children || []).length) {
            warnings.push('复合属性「' + ent.name + '.' + a.name + '」没有子属性，已忽略。');
          }
        } else {
          cols.push({ id:a.id,name: ident(a.name), type: inferType(a.name, a.type), key: !!a.key, note: optNote });
        }
      });
      return cols;
    }

    function addColumn(table:Table, col:Column) {
      const rec = {
        name: ident(col.name), type: col.type || 'VARCHAR(255)',
        pk: !!col.pk, nn: !!col.nn, uniq: !!col.uniq,
        fk: col.fk || null, note: col.note || '',...(col.sources?{sources:col.sources}:{})
      };
      table.columns.push(rec);
      return rec;
    }
    function leaves(group:Field,prefix:string,visit:(f:Field,name:string)=>void){
      for(const field of group.children||[]){
        if(virtual(field))continue
        const name=prefix+field.name
        if(field.children?.length)leaves(field,name+'_',visit)
        else visit(field,name)
      }
    }
    function addRelAttributes(table:Table, rel:Relation) {
      rel.attributes.forEach(function (a) {
        if(virtual(a))return
        if (a.multi) {
          addColumn(table, { name: a.name, type: 'TEXT', fk: null });
          notes.push('关系「' + rel.name + '」的多值属性「' + a.name + '」以 TEXT 存储。');
          return;
        }
        if (a.composite) {
          leaves(a,a.name+'_',(c,name)=>{
            addColumn(table, { name: ident(name), sources:sources(c), type: inferType(c.name, c.type) });
          });
          return;
        }
        addColumn(table, { name: a.name, sources:sources(a), type: inferType(a.name, a.type) });
      });
    }
    function pkColumnsOf(table:Table) { return table.columns.filter(function (c) { return c.pk; }); }

    /* ---- 1. 按父实体与所有者深度排序，逐个实体建表（支持三种 ISA 策略） ---- */
    const pm = parents;
    const notedIsaConstraints:Record<string,boolean> = Object.create(null);
    const notedSingleNull:Record<string,boolean> = Object.create(null);
    const isaByParent = new Map<string, Isa>();
    const isaByChild = new Map<string, Isa>();
    model.isas.forEach(function (isa) {
      if (!isa.parentId || !getEntity(isa.parentId)) return;
      const validKids = (isa.childIds || []).filter(cid => cid !== isa.parentId && !!getEntity(cid));
      if (!validKids.length) return;
      if (!isaByParent.has(isa.parentId)) isaByParent.set(isa.parentId, isa);
      validKids.forEach(cid => { if (!isaByChild.has(cid)) isaByChild.set(cid, isa); });
    });
    const foldedIntoRoot = new Map<string, Entity>();
    const foldedChildIds = new Set<string>();
    const pushedDownParent = new Set<string>();
    const pushedDownCols = new Map<string, {ent:Entity, cols:ReturnType<typeof entityColumns>, hasSurrogate:boolean}>();
    // Resolve single-table folds first so multi-level single-table chains map to the same root table.
    function resolveFoldRoot(id:string, seen=new Set<string>()):Entity|null {
      if (seen.has(id)) return null;
      seen.add(id);
      const isa = isaByChild.get(id);
      if (!isa || !isa.parentId || isaStrategyOf(isa) !== 'single-table') return null;
      const parent = getEntity(isa.parentId);
      if (!parent) return null;
      return resolveFoldRoot(parent.id, seen) || parent;
    }
    model.entities.forEach(ent => {
      const root = resolveFoldRoot(ent.id);
      if (root && root.id !== ent.id) {
        foldedIntoRoot.set(ent.id, root);
        foldedChildIds.add(ent.id);
      }
    });
    isaByParent.forEach((isa, pid) => {
      if (isaStrategyOf(isa) === 'concrete-subtypes' && !foldedIntoRoot.has(pid)) {
        const validKids = (isa.childIds || []).filter(cid => cid !== pid && !!getEntity(cid));
        if (validKids.length) pushedDownParent.add(pid);
      }
    });
    function concreteLeafIds(entityId:string, seen=new Set<string>()):string[] {
      if (seen.has(entityId)) return [];
      seen.add(entityId);
      if (!pushedDownParent.has(entityId)) return [entityId];
      const isa = isaByParent.get(entityId);
      if (!isa) return [entityId];
      const out:string[] = [];
      for (const cid of isa.childIds || []) {
        if (cid === entityId || !getEntity(cid)) continue;
        out.push(...concreteLeafIds(cid, seen));
      }
      return out;
    }
    function pushedAncestorChain(entityId:string):Entity[] {
      const chain:Entity[] = [];
      const seen = new Set<string>([entityId]);
      let cur = pm[entityId];
      while (cur && !seen.has(cur) && pushedDownParent.has(cur)) {
        seen.add(cur);
        const anc = getEntity(cur);
        if (!anc) break;
        chain.unshift(anc);
        cur = pm[cur];
      }
      return chain;
    }
    function ensureSingleTableDiscriminator(isa:Isa, parent:Entity, pt:Table) {
      if (notedIsaConstraints[isa.id]) return;
      notedIsaConstraints[isa.id] = true;
      const tot = isa.totality === 'p' ? 'p' : 't';
      const exc = isa.exclusivity === 'o' ? 'o' : 'e';
      const code = tot + ',' + exc;
      const validKids = (isa.childIds || []).map(cid => getEntity(cid)).filter((e): e is Entity => !!e && e.id !== parent.id);
      const childNames = validKids.map(c => c.name);
      if (exc === 'e') {
        const disc = ident(util.lowerFirst(parent.name) + '_type');
        addColumn(pt, {
          name: disc, type: 'VARCHAR(32)', nn: tot === 't',
          note: 'ISA discriminator (' + childNames.join(' | ') + ')'
        });
        const checkSql = tot === 't'
          ? disc + " IN ('" + childNames.join("', '") + "')"
          : disc + " IS NULL OR " + disc + " IN ('" + childNames.join("', '") + "')";
        notes.push(tr(
          'ISA 单表映射 (' + code + ')「' + parent.name + '」：子实体（' + childNames.join(', ') + '）合并到父表 ' + pt.name + '，新增区分列 ' + disc + (tot === 't' ? ' (NOT NULL)' : ' (可空)') + '；需配合 CHECK (' + checkSql + ') 约束。',
          'ISA single-table (' + code + ') "' + parent.name + '": merged subtypes (' + childNames.join(', ') + ') into ' + pt.name + ' with discriminator ' + disc + (tot === 't' ? ' (NOT NULL)' : ' (nullable)') + '; add CHECK (' + checkSql + ').',
          'ISA tabella unica (' + code + ') "' + parent.name + '": sottotipi (' + childNames.join(', ') + ') accorpati in ' + pt.name + ' con discriminatore ' + disc + (tot === 't' ? ' (NOT NULL)' : ' (nullable)') + '; aggiungi CHECK (' + checkSql + ').'
        ));
      } else {
        const flags:string[] = [];
        validKids.forEach(c => {
          const fname = ident('is_' + util.lowerFirst(c.name));
          flags.push(fname);
          addColumn(pt, { name: fname, type: 'BOOLEAN', nn: true, note: 'ISA flag ' + c.name });
        });
        notes.push(tr(
          'ISA 单表映射 (' + code + ')「' + parent.name + '」：重叠子实体（' + childNames.join(', ') + '）合并到父表 ' + pt.name + '，新增布尔标志列 ' + flags.join(', ') + (tot === 't' ? '；需 CHECK (' + flags.join(' OR ') + ') 保证全参与。' : '（全为 false 表示仅父实体实例）。'),
          'ISA single-table (' + code + ') "' + parent.name + '": merged overlapping subtypes (' + childNames.join(', ') + ') into ' + pt.name + ' with boolean flags ' + flags.join(', ') + (tot === 't' ? '; add CHECK (' + flags.join(' OR ') + ') for totality.' : ' (all false for parent-only instances).'),
          'ISA tabella unica (' + code + ') "' + parent.name + '": sottotipi sovrapposti (' + childNames.join(', ') + ') accorpati in ' + pt.name + ' con flag booleani ' + flags.join(', ') + (tot === 't' ? '; aggiungi CHECK (' + flags.join(' OR ') + ') per la totalità.' : ' (tutti false per istanze solo padre).')
        ));
      }
    }

    const entities = model.entities.slice().sort(function (a, b) {
      const da = entityDepth(model, a.id) + weakDepth(model, a.id);
      const db = entityDepth(model, b.id) + weakDepth(model, b.id);
      if (da !== db) return da - db;
      if (a.weak !== b.weak) return a.weak ? 1 : -1;
      return 0;
    });

    entities.forEach(function (ent) {
      const cols = entityColumns(ent);
      const fieldMap=new Map(fields(ent.attributes).map(f=>[f.id,f]))

      /* Strategy C parent: eliminate parent table and record attributes for concrete subtypes */
      if (pushedDownParent.has(ent.id)) {
        const isa = isaByParent.get(ent.id)!;
        const tot = isa.totality === 'p' ? 'p' : 't';
        const exc = isa.exclusivity === 'o' ? 'o' : 'e';
        const code = tot + ',' + exc;
        const validKids = (isa.childIds || []).map(cid => getEntity(cid)).filter((e): e is Entity => !!e && e.id !== ent.id);
        const keyCols = cols.filter(c => c.key);
        const topParentId = pm[ent.id];
        const hasAncestorPk = !!(topParentId && (tableByEntity[topParentId] || pushedDownCols.has(topParentId)));
        const hasSurrogate = !keyCols.length && !hasAncestorPk;
        if (hasSurrogate) {
          warnings.push(tr(
            '父实体「' + ent.name + '」没有主键，下沉到具体子表时将生成代理主键 id。',
            'Parent entity "' + ent.name + '" has no primary key; surrogate key id will be pushed down to concrete subtype tables.',
            'L’entità padre "' + ent.name + '" non ha chiave primaria; la chiave surrogata id sarà propagata alle sottotabelle concrete.'
          ));
        }
        pushedDownCols.set(ent.id, { ent, cols, hasSurrogate });
        if (!notedIsaConstraints[isa.id]) {
          notedIsaConstraints[isa.id] = true;
          notes.push(tr(
            'ISA 下沉到具体子表 (' + code + ')「' + ent.name + '」：移除父表，将父实体主键与属性复制到各具体子表（' + validKids.map(c => c.name).join(', ') + '）。',
            'ISA concrete-subtypes (' + code + ') "' + ent.name + '": parent table removed; parent PK and attributes pushed down into concrete child tables (' + validKids.map(c => c.name).join(', ') + ').',
            'ISA sottotipi concreti (' + code + ') "' + ent.name + '": tabella padre rimossa; chiave primaria e attributi del padre copiati nelle sottotabelle concrete (' + validKids.map(c => c.name).join(', ') + ').'
          ));
          if (tot === 'p') {
            warnings.push(tr(
              '警告：ISA「' + ent.name + '」为部分参与 (p)，使用「下沉到具体子表」策略后无法存储不属于任何子类的父实体实例。',
              'Warning: ISA "' + ent.name + '" is partial (p); concrete-subtypes removes the parent table so parent-only instances cannot be stored.',
              'Avviso: ISA "' + ent.name + '" è parziale (p); i sottotipi concreti eliminano la tabella padre e impediscono di memorizzare istanze solo padre.'
            ));
          }
          if (exc === 'o') {
            warnings.push(tr(
              '警告：ISA「' + ent.name + '」为重叠泛化 (o)，使用「下沉到具体子表」策略会在多个子表间重复存储父实体数据。',
              'Warning: ISA "' + ent.name + '" is overlapping (o); concrete-subtypes duplicates parent attributes across sibling child tables.',
              'Avviso: ISA "' + ent.name + '" è sovrapposta (o); i sottotipi concreti duplicano gli attributi del padre tra le sottotabelle.'
            ));
          }
        }
        return;
      }

      /* Strategy B child: fold child attributes (nullable) into root parent table */
      const foldRoot = foldedIntoRoot.get(ent.id);
      if (foldRoot && tableByEntity[foldRoot.id]) {
        const pt = tableByEntity[foldRoot.id];
        const directIsa = isaByChild.get(ent.id);
        const directParent = directIsa?.parentId ? getEntity(directIsa.parentId) : foldRoot;
        if (directIsa && directParent) ensureSingleTableDiscriminator(directIsa, directParent, pt);
        tableByEntity[ent.id] = pt;
        // Detect column-name collisions with parent table or sibling subtypes in the same ISA
        const siblingNames = new Map<string, number>();
        if (directIsa) {
          for (const cid of directIsa.childIds || []) {
            const sib = getEntity(cid);
            if (!sib) continue;
            for (const sc of entityColumns(sib)) {
              const k = sc.name.toLowerCase();
              siblingNames.set(k, (siblingNames.get(k) || 0) + 1);
            }
          }
        }
        const existingInPt = new Set(pt.columns.map(c => c.name.toLowerCase()));
        const mapped = ent.candidateKeys?.length ? new Map<string, Column>() : null;
        cols.forEach(c => {
          const lower = c.name.toLowerCase();
          const collides = existingInPt.has(lower) || (siblingNames.get(lower) || 0) > 1;
          const colName = collides ? ident(util.lowerFirst(ent.name) + '_' + c.name) : c.name;
          const rec = addColumn(pt, {
            name: colName, type: c.type, sources: sources(fieldMap.get(c.id)!),
            pk: false, nn: false, uniq: !!c.key, note: 'ISA ' + ent.name + ' (NULL)'
          });
          existingInPt.add(rec.name.toLowerCase());
          mapped?.set(c.id, rec);
          if (c.key) {
            notes.push(tr(
              'ISA 单表子实体「' + ent.name + '」的键属性「' + c.name + '」合并为可空唯一列 ' + rec.name + '。',
              'Single-table subtype "' + ent.name + '" key "' + c.name + '" merged as nullable UNIQUE column ' + rec.name + '.',
              'La chiave "' + c.name + '" del sottotipo "' + ent.name + '" diventa colonna UNIQUE nullable ' + rec.name + '.'
            ));
          }
        });
        if (cols.length && directIsa && !notedSingleNull[directIsa.id]) {
          notedSingleNull[directIsa.id] = true;
          notes.push(tr(
            'NULL 风险：单表 ' + pt.name + ' 中的子类型专用列均允许为 NULL，需配合区分列 CHECK 或应用校验防止错填。',
            'NULL risk: subtype-specific columns in ' + pt.name + ' are nullable; enforce alignment with discriminator via CHECK or application logic.',
            'Rischio NULL: le colonne specifiche dei sottotipi in ' + pt.name + ' sono nullable; verifica coerenza con il discriminatore tramite CHECK.'
          ));
        }
        if (mapped) {
          for (const { key, error } of inspectKeys(ent)) {
            const members = key.members.map(id => mapped.get(id)).filter((c): c is Column => !!c);
            if (error || members.length !== key.members.length) {
              warnings.push(ent.name + ' · ' + key.name + ' · ' + tr('未生成备用标识符', 'Alternate key omitted', 'Identificatore alternativo omesso'));
              continue;
            }
            if (members.length === 1) members[0].uniq = true;
            else pt.uniqueGroups.push(members);
          }
        }
        dedupe(pt);
        return;
      }

      const table:Table = {...(linked?{sources:sources(ent)}:{}),
        name: claimTableName(ent.name),
        sourceLabel: ent.weak ? '弱实体' : '实体',
        columns: [], uniqueGroups: [], entityId: ent.id
      };
      const mapped=ent.candidateKeys?.length?new Map<string,Column>():null
      function addField(id:string,column:Column){
        const result=addColumn(table,{...column,sources:sources(fieldMap.get(id)!)})
        mapped?.set(id,result)
      }
      const parentId = pm[ent.id];
      const parent = parentId ? getEntity(parentId) : null;
      const pushedAncestors = !ent.weak && parent && pushedDownParent.has(parent.id) ? pushedAncestorChain(ent.id) : [];
      let pkSet = false;

      if (ent.weak) {
        const ow = findOwner(model, ent);
        if (ow && tableByEntity[ow.owner.id]) {
          const ot = tableByEntity[ow.owner.id];
          const fks = pkColumnsOf(ot);
          if (!fks.length) warnings.push('所有者实体「' + ow.owner.name + '」没有主键，弱实体「' + ent.name + '」无法继承主键。');
          fks.forEach(function (pc) {
            addColumn(table, {
              name: util.lowerFirst(ot.name) + '_' + pc.name, type: pc.type, sources:pc.sources, pk: true, nn: true,
              fk: { table: ot.name, column: pc.name, group: 'weak:' + ow.rel.id + ':' + ot.name }, note: '标识关系'
            });
          });
          const partials = cols.filter(function (c) { return c.key; });
          partials.forEach(function (c) { addField(c.id, { name: c.name, type: c.type, pk: true, nn: true, note: '部分键' }); });
          identifierRelsNote(identifyingRels, ow.rel.id);
          notes.push('弱实体「' + ent.name + '」：主键 = 所有者「' + ow.owner.name + '」主键 + 部分键（' +
            (partials.length ? partials.map(function (c) { return c.name; }).join(', ') : '无') + '）。');
          pkSet = true;
        } else {
          warnings.push('弱实体「' + ent.name + '」没有找到标识关系，将使用代理主键。');
        }
      } else if (pushedAncestors.length) {
        // Strategy C child: inherit PK and all attributes from pushed-down parent chain (no FK to dropped parent).
        const topAnc = pushedAncestors[0];
        const grandParentId = pm[topAnc.id];
        const grandParentTable = grandParentId ? tableByEntity[grandParentId] : null;
        if (grandParentTable) {
          const gpFks = pkColumnsOf(grandParentTable);
          gpFks.forEach(pc => {
            addColumn(table, {
              name: pc.name, type: pc.type, sources: pc.sources, pk: true, nn: true,
              fk: { table: grandParentTable.name, column: pc.name, group: 'isa:' + grandParentId + ':' + grandParentTable.name },
              note: '继承自 ' + topAnc.name
            });
          });
          if (gpFks.length) pkSet = true;
        }
        pushedAncestors.forEach(anc => {
          const info = pushedDownCols.get(anc.id);
          if (!info) return;
          const ancFieldMap = new Map(fields(anc.attributes).map(f => [f.id, f]));
          const ancMapped = anc.candidateKeys?.length ? new Map<string, Column>() : null;
          const ancKeys = info.cols.filter(c => c.key);
          if (!pkSet) {
            if (ancKeys.length) {
              ancKeys.forEach(c => {
                const rec = addColumn(table, { name: c.name, type: c.type, sources: sources(ancFieldMap.get(c.id)!), pk: true, nn: true, note: '继承自 ' + anc.name });
                ancMapped?.set(c.id, rec);
              });
              pkSet = true;
            } else if (info.hasSurrogate) {
              addColumn(table, { name: 'id', type: 'INT', pk: true, nn: true, note: '代理主键自 ' + anc.name });
              pkSet = true;
            }
          }
          info.cols.forEach(c => {
            if (c.key && ancKeys.includes(c) && table.columns.some(existing => existing.pk && existing.name === ident(c.name))) return;
            const rec = addColumn(table, {
              name: c.name, type: c.type, sources: sources(ancFieldMap.get(c.id)!),
              uniq: !!c.key, note: '继承自 ' + anc.name
            });
            ancMapped?.set(c.id, rec);
          });
          if (ancMapped) {
            for (const { key, error } of inspectKeys(anc)) {
              const members = key.members.map(id => ancMapped.get(id)).filter((c): c is Column => !!c);
              if (error || members.length !== key.members.length) continue;
              for (const col of members) col.nn = true;
              if (members.length === 1) members[0].uniq = true;
              else table.uniqueGroups.push(members);
            }
          }
        });
      } else if (parent && tableByEntity[parent.id]) {
        const pt = tableByEntity[parent.id];
        const fks = pkColumnsOf(pt);
        fks.forEach(function (pc) {
          addColumn(table, {
            name: pc.name, type: pc.type, sources:pc.sources, pk: true, nn: true,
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
          keyCols.forEach(function (c) { addField(c.id, { name: c.name, type: c.type, pk: true, nn: true }); });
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
          addField(c.id, { name: c.name, type: c.type });
        });
      } else {
        // 已有主键（弱实体 / 子实体）：其余属性全部作为普通列
        cols.forEach(function (c) {
          if (ent.weak && c.key) return;
          if (parent && !ent.weak) {
            addField(c.id, { name: c.name, type: c.type, uniq: !!c.key });
            if (c.key) notes.push('ISA 子实体「' + ent.name + '」的原主键「' + c.name + '」改为唯一约束。');
          } else {
            addField(c.id, { name: c.name, type: c.type });
          }
        });
      }

      if(mapped)for(const {key,error} of inspectKeys(ent)){
        const members=key.members.map(id=>mapped.get(id)).filter((c):c is Column=>!!c)
        if(error||members.length!==key.members.length){
          warnings.push(ent.name+' · '+key.name+' · '+tr('未生成备用标识符','Alternate key omitted','Identificatore alternativo omesso'))
          continue
        }
        for(const column of members)column.nn=true
        if(members.length===1)members[0].uniq=true
        else table.uniqueGroups.push(members)
      }
      dedupe(table);
      tables.push(table);
      tableByEntity[ent.id] = table;
      // Ensure single-table ISA with 0-attribute children still gets its discriminator column on parent
      const ownIsa = isaByParent.get(ent.id);
      if (ownIsa && isaStrategyOf(ownIsa) === 'single-table') {
        ensureSingleTableDiscriminator(ownIsa, ent, table);
        dedupe(table);
      }
    });

    /* ---- 2. 多值属性 -> 独立表 ---- */
    model.entities.forEach(function (ent) {
      const targetTables: { ownerName: string, table: Table, pushed: boolean }[] = [];
      if (pushedDownParent.has(ent.id)) {
        for (const cid of concreteLeafIds(ent.id)) {
          const ct = tableByEntity[cid];
          const ce = getEntity(cid);
          if (ct && ce) targetTables.push({ ownerName: ce.name, table: ct, pushed: true });
        }
      } else if (tableByEntity[ent.id]) {
        targetTables.push({ ownerName: ent.name, table: tableByEntity[ent.id], pushed: false });
      }
      ent.attributes.forEach(function (a) {
        if (!a.multi||virtual(a)) return;
        const minReq = a.min ? ' (min='+a.min+')' : '';
        targetTables.forEach(({ ownerName, table: et, pushed }) => {
          if (a.composite && a.children?.length) {
            const mt:Table = {...(linked?{sources:sources(a)}:{}), name: claimTableName(ownerName + '_' + a.name), sourceLabel: '多值复合属性', columns: [], uniqueGroups: [], entityId: ent.id };
            const fks = et ? pkColumnsOf(et) : [];
            fks.forEach(function (pc) {
              addColumn(mt, { name: util.lowerFirst(et.name) + '_' + pc.name, type: pc.type, sources:pc.sources, pk: true, nn: true, fk: { table: et.name, column: pc.name, group: 'mv:' + a.id + ':' + et.name } });
            });
            leaves(a,'',(c,name)=>{
              addColumn(mt, { name, sources:sources(c), type: inferType(c.name, c.type), pk: true, nn: true });
            });
            dedupe(mt);
            tables.push(mt);
            notes.push((pushed ? 'ISA 下沉：' : '') + '多值复合属性「' + ent.name + '.' + a.name + '」生成独立表 ' + mt.name + minReq + '。');
            return;
          }
          const mt:Table = {...(linked?{sources:sources(a)}:{}), name: claimTableName(ownerName + '_' + a.name), sourceLabel: '多值属性', columns: [], uniqueGroups: [], entityId: ent.id };
          const fks = et ? pkColumnsOf(et) : [];
          if (et) {
            fks.forEach(function (pc) {
              addColumn(mt, { name: util.lowerFirst(et.name) + '_' + pc.name, type: pc.type, sources:pc.sources, pk: true, nn: true, fk: { table: et.name, column: pc.name, group: 'mv:' + a.id + ':' + et.name } });
            });
          }
          addColumn(mt, { name: 'value', sources:sources(a), type: inferType(a.name, a.type), pk: true, nn: true });
          dedupe(mt);
          tables.push(mt);
          notes.push((pushed ? 'ISA 下沉：' : '') + '多值属性「' + ent.name + '.' + a.name + '」生成独立表 ' + mt.name + '（主键 = 实体主键 + value）' + minReq + '。');
        });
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

      /* Strategy C redirect: relationships targeting an eliminated concrete-subtypes parent */
      const hasPushedPart = rel.participants.some(p => pushedDownParent.has(p.entityId));
      if (hasPushedPart) {
        const validParts = rel.participants.map(p => ({ p, ent: getEntity(p.entityId) })).filter((x): x is { p: Relation['participants'][number], ent: Entity } => !!x.ent);
        if (!validParts.length) { warnings.push('关系「' + rel.name + '」没有有效参与实体，已跳过。'); return; }
        const fkNameSimple = (tbl: Table, pc: Column) => util.lowerFirst(tbl.name) + '_' + pc.name;
        const expandedLists = validParts.map(({ p, ent }) => {
          const leafIds = concreteLeafIds(ent.id);
          return leafIds.map(id => ({ p, origEnt: ent, ent: getEntity(id)!, table: tableByEntity[id] })).filter(x => !!x.ent && !!x.table);
        });
        if (expandedLists.some(list => !list.length)) {
          warnings.push('关系「' + rel.name + '」的目标父实体无具体子表，已跳过。');
          return;
        }
        // Binary relationship where exactly one side is a pushed-down parent
        if (validParts.length === 2 && (pushedDownParent.has(validParts[0].ent.id) !== pushedDownParent.has(validParts[1].ent.id))) {
          const pushedIdx = pushedDownParent.has(validParts[0].ent.id) ? 0 : 1;
          const otherIdx = 1 - pushedIdx;
          const pushedSide = validParts[pushedIdx];
          const otherSide = expandedLists[otherIdx][0];
          const concreteSides = expandedLists[pushedIdx];
          const childTableNames = concreteSides.map(s => s.table.name).join(', ');
          if (pushedSide.p.max === '1' && otherSide.p.max !== '1') {
            // 1:N with parent on 1-side -> push FK onto each concrete child table cleanly!
            const otherPk = pkColumnsOf(otherSide.table);
            if (!otherPk.length) { warnings.push('关系「' + rel.name + '」无法生成外键（' + otherSide.table.name + ' 没有主键）。'); return; }
            concreteSides.forEach(cs => {
              const grp = 'rel:' + rel.id + ':' + otherSide.p.id + ':' + otherSide.table.name;
              const prefix = (otherSide.p.role && otherSide.p.role.trim()) ? ident(otherSide.p.role) : util.lowerFirst(otherSide.table.name);
              otherPk.forEach(pc => {
                addColumn(cs.table, {
                  name: prefix + '_' + pc.name, type: pc.type, sources: pc.sources,
                  nn: pushedSide.p.min >= 1, fk: { table: otherSide.table.name, column: pc.name, group: grp }, note: '1:N ' + rel.name
                });
              });
              addRelAttributes(cs.table, rel);
              dedupe(cs.table);
            });
            notes.push(tr(
              'ISA 下沉重定向：1:N 关系「' + rel.name + '」的外键下沉到各具体子表（' + childTableNames + '），引用 ' + otherSide.table.name + '。',
              'ISA concrete-subtypes redirect: 1:N relationship "' + rel.name + '" FK pushed to concrete child tables (' + childTableNames + ') referencing ' + otherSide.table.name + '.',
              'Reindirizzamento ISA sottotipi concreti: chiave esterna della relazione 1:N "' + rel.name + '" aggiunta alle sottotabelle (' + childTableNames + ') verso ' + otherSide.table.name + '.'
            ));
            return;
          }
          if (pushedSide.p.max === '1' && otherSide.p.max === '1') {
            // 1:1 -> place unique FK on each concrete child table referencing the concrete other table
            const otherPk = pkColumnsOf(otherSide.table);
            if (!otherPk.length) { warnings.push('关系「' + rel.name + '」无法生成外键（' + otherSide.table.name + ' 没有主键）。'); return; }
            concreteSides.forEach(cs => {
              const singleUq = otherPk.length === 1;
              const uqGroup: Column[] = [];
              const grp = 'rel:' + rel.id + ':' + otherSide.p.id + ':' + otherSide.table.name;
              const prefix = (otherSide.p.role && otherSide.p.role.trim()) ? ident(otherSide.p.role) : util.lowerFirst(otherSide.table.name);
              otherPk.forEach(pc => {
                const rec = addColumn(cs.table, {
                  name: prefix + '_' + pc.name, type: pc.type, sources: pc.sources,
                  nn: pushedSide.p.min >= 1, uniq: singleUq,
                  fk: { table: otherSide.table.name, column: pc.name, group: grp }, note: '1:1 ' + rel.name
                });
                if (!singleUq) uqGroup.push(rec);
              });
              if (!singleUq && uqGroup.length > 1) cs.table.uniqueGroups.push(uqGroup);
              addRelAttributes(cs.table, rel);
              dedupe(cs.table);
            });
            notes.push(tr(
              'ISA 下沉重定向：1:1 关系「' + rel.name + '」的外键下沉到各具体子表（' + childTableNames + '），需额外检查跨子表唯一性。',
              'ISA concrete-subtypes redirect: 1:1 relationship "' + rel.name + '" unique FK pushed to concrete child tables (' + childTableNames + '); cross-table uniqueness needs extra check.',
              'Reindirizzamento ISA sottotipi concreti: chiave esterna univoca 1:1 "' + rel.name + '" copiata in (' + childTableNames + '); univocità globale da verificare.'
            ));
            return;
          }
          if (otherSide.p.max === '1' && pushedSide.p.max !== '1') {
            // 1:N with parent on N-side -> polymorphic FK: add one nullable FK per concrete child on otherSide.table
            concreteSides.forEach(cs => {
              const pk = pkColumnsOf(cs.table);
              if (!pk.length) return;
              const grp = 'rel:' + rel.id + ':' + cs.ent.id + ':' + cs.table.name;
              pk.forEach(pc => {
                addColumn(otherSide.table, {
                  name: fkNameSimple(cs.table, pc), type: pc.type, sources: pc.sources,
                  nn: false, fk: { table: cs.table.name, column: pc.name, group: grp }, note: '1:N ' + rel.name + ' (ISA)'
                });
              });
            });
            addRelAttributes(otherSide.table, rel);
            dedupe(otherSide.table);
            notes.push(tr(
              'ISA 下沉重定向：1:N 关系「' + rel.name + '」在 ' + otherSide.table.name + ' 中为每个具体子表（' + childTableNames + '）各生成可空外键，需加互斥 CHECK 约束。',
              'ISA concrete-subtypes redirect: 1:N relationship "' + rel.name + '" adds nullable per-subtype FKs on ' + otherSide.table.name + ' referencing (' + childTableNames + '); add mutual-exclusion CHECK.',
              'Reindirizzamento ISA sottotipi concreti: la relazione 1:N "' + rel.name + '" aggiunge chiavi esterne nullable in ' + otherSide.table.name + ' verso (' + childTableNames + '); aggiungi CHECK di esclusività.'
            ));
            warnings.push(tr(
              '多态外键提示：' + otherSide.table.name + ' 引用已下沉父实体「' + pushedSide.ent.name + '」，拆分为多个可空外键（' + childTableNames + '）。',
              'Polymorphic FK notice: ' + otherSide.table.name + ' references pushed-down parent "' + pushedSide.ent.name + '", split into nullable FKs (' + childTableNames + ').',
              'Avviso FK polimorfica: ' + otherSide.table.name + ' riferisce il padre eliminato "' + pushedSide.ent.name + '", suddiviso in FK nullable (' + childTableNames + ').'
            ));
            return;
          }
        }
        // N:M, n-ary, unary, or parent-to-parent: generate one junction table per concrete combination (capped safely)
        let combos: typeof expandedLists[number][] = [[]];
        for (const list of expandedLists) {
          const next: typeof expandedLists[number][] = [];
          for (const prefix of combos) {
            for (const item of list) {
              if (next.length >= 16) break;
              next.push([...prefix, item]);
            }
          }
          combos = next;
        }
        const createdNames: string[] = [];
        combos.forEach(combo => {
          const suffix = combo.filter(s => pushedDownParent.has(s.origEnt.id)).map(s => s.ent.name).join('_');
          const jt: Table = { ...(linked ? { sources: sources(rel) } : {}), name: claimTableName(rel.name + (suffix ? '_' + suffix : '')), sourceLabel: 'ISA 展开关系 ' + rel.name, columns: [], uniqueGroups: [] };
          const seenTbl = new Map<string, number>();
          combo.forEach((side, idx) => {
            const pk = pkColumnsOf(side.table);
            if (!pk.length) return;
            const cnt = (seenTbl.get(side.table.name) || 0) + 1;
            seenTbl.set(side.table.name, cnt);
            const grp = 'rel:' + rel.id + ':' + side.p.id + ':' + idx + ':' + side.table.name;
            pk.forEach(pc => {
              const colName = (side.p.role && side.p.role.trim())
                ? ident(side.p.role) + '_' + pc.name
                : (cnt > 1 ? util.lowerFirst(side.table.name) + '_' + cnt + '_' + pc.name : fkNameSimple(side.table, pc));
              addColumn(jt, { name: colName, type: pc.type, sources: pc.sources, pk: true, nn: true, fk: { table: side.table.name, column: pc.name, group: grp } });
            });
          });
          addRelAttributes(jt, rel);
          dedupe(jt);
          tables.push(jt);
          createdNames.push(jt.name);
        });
        notes.push(tr(
          'ISA 下沉重定向：关系「' + rel.name + '」按具体子表展开为关联表：' + createdNames.join(', ') + '。',
          'ISA concrete-subtypes redirect: relationship "' + rel.name + '" expanded into per-subtype junction tables: ' + createdNames.join(', ') + '.',
          'Reindirizzamento ISA sottotipi concreti: relazione "' + rel.name + '" espansa nelle tabelle associative: ' + createdNames.join(', ') + '.'
        ));
        return;
      }

      type Side={p:Relation["participants"][number],ent:Entity,table:Table}
      const parts = rel.participants.map(function (p) {
        const ent = getEntity(p.entityId);
        return { p: p, ent: ent, table: ent ? tableByEntity[ent.id] : null };
      }).filter((x):x is Side=>!!x.ent&&!!x.table);
      if (!parts.length) { warnings.push('关系「' + rel.name + '」没有有效参与实体，已跳过。'); return; }
      if (parts.length !== rel.participants.length) warnings.push('关系「' + rel.name + '」有参与实体不存在，已跳过缺失的部分。');

      // Emit redirect note for any participant folded into its parent table via single-table ISA
      parts.forEach(side => {
        if (foldedChildIds.has(side.ent.id)) {
          notes.push(tr(
            'ISA 单表重定向：关系「' + rel.name + '」原连接子实体「' + side.ent.name + '」，外键重定向至父表 ' + side.table.name + '（需配合区分列校验）。',
            'ISA single-table redirect: relationship "' + rel.name + '" on subtype "' + side.ent.name + '" redirects FK to parent table ' + side.table.name + ' (validate subtype via discriminator).',
            'Reindirizzamento ISA tabella unica: la relazione "' + rel.name + '" sul sottotipo "' + side.ent.name + '" punta alla tabella padre ' + side.table.name + ' (verifica discriminatore).'
          ));
        }
      });

      if (parts.length === 1) {
        const a = parts[0];
        if (a.p.max === '1') {
          const fks = pkColumnsOf(a.table);
          if (!fks.length) { warnings.push('关系「' + rel.name + '」无法生成外键（目标表没有主键）。'); return; }
          const prefix = (a.p.role && a.p.role.trim()) ? ident(a.p.role) : util.lowerFirst(a.table.name);
          const grp = 'rel:' + rel.id + ':' + a.p.id + ':' + a.table.name;
          const nn = !foldedChildIds.has(a.ent.id) && a.p.min >= 1;
          fks.forEach(function (pc) {
            addColumn(a.table, {
              name: prefix + '_' + pc.name, type: pc.type, sources:pc.sources,
              nn, fk: { table: a.table.name, column: pc.name, group: grp }, note: '一元关系 ' + rel.name
            });
          });
          addRelAttributes(a.table, rel);
          dedupe(a.table);
          notes.push('一元关系「' + rel.name + '」：在 ' + a.table.name + ' 中增加自引用外键。');
        } else {
          const jt:Table = {...(linked?{sources:sources(rel)}:{}), name: claimTableName(rel.name), sourceLabel: '一元关系 ' + rel.name, columns: [], uniqueGroups: [] };
          const fks = pkColumnsOf(a.table);
          if (!fks.length) { warnings.push('关系「' + rel.name + '」无法生成关联表（目标表没有主键）。'); return; }
          const prefix = util.lowerFirst(a.table.name);
          const grp1 = 'rel:' + rel.id + ':u1:' + a.table.name;
          const grp2 = 'rel:' + rel.id + ':u2:' + a.table.name;
          fks.forEach(function (pc) {
            addColumn(jt, { name: prefix + '_1_' + pc.name, type: pc.type, sources:pc.sources, pk: true, nn: true, fk: { table: a.table.name, column: pc.name, group: grp1 } });
            addColumn(jt, { name: prefix + '_2_' + pc.name, type: pc.type, sources:pc.sources, pk: true, nn: true, fk: { table: a.table.name, column: pc.name, group: grp2 } });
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
          if (side && otherSide && side.table === otherSide.table) {
            return ident(util.lowerFirst(otherSide.ent.name)) + '_' + pc.name;
          }
          return fkName(otherSide.table, pc);
        };
        if (A.p.max === '1' && B.p.max === '1') {
          // 1:1：外键放在完全参与（min=1）的一侧
          let holder = A, other = B;
          if (A.p.min >= 1 && B.p.min < 1) { holder = A; other = B; }
          else if (B.p.min >= 1 && A.p.min < 1) { holder = B; other = A; }
          const otherPk = pkColumnsOf(other.table);
          if (!otherPk.length) { warnings.push('关系「' + rel.name + '」无法生成外键（' + other.table.name + ' 没有主键）。'); return; }
          const singleUq = otherPk.length === 1;
          const uqGroup:Column[] = [];
          const grp = 'rel:' + rel.id + ':' + other.p.id + ':' + other.table.name;
          const nn = !foldedChildIds.has(holder.ent.id) && holder.p.min >= 1;
          otherPk.forEach(function (pc) {
            const colRec = addColumn(holder.table, {
              name: fkColName(holder, other, pc, ''), type: pc.type, sources:pc.sources, nn,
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
        if (A.p.max !== '1' && B.p.max !== '1') {
          const jt:Table = {...(linked?{sources:sources(rel)}:{}), name: claimTableName(rel.name), sourceLabel: 'N:M 关系 ' + rel.name, columns: [], uniqueGroups: [] };
          const isRecursive = A.ent.id === B.ent.id;
          const sameTable = A.table === B.table;
          [A, B].forEach(function (side, idx) {
            const pk = pkColumnsOf(side.table);
            if (!pk.length) { warnings.push('关系「' + rel.name + '」无法生成关联表（' + side.table.name + ' 没有主键）。'); return; }
            const grp = 'rel:' + rel.id + ':' + side.p.id + ':' + side.table.name;
            pk.forEach(function (pc) {
              let colName;
              if (side.p.role && side.p.role.trim()) colName = ident(side.p.role) + '_' + pc.name;
              else if (isRecursive) colName = util.lowerFirst(side.table.name) + '_' + (idx + 1) + '_' + pc.name;
              else if (sameTable) colName = ident(util.lowerFirst(side.ent.name)) + '_' + pc.name;
              else colName = fkName(side.table, pc);
              addColumn(jt, {
                name: colName, type: pc.type, sources:pc.sources, pk: true, nn: true,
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
        const oneFolded = foldedChildIds.has(one.ent.id);
        const nn = !oneFolded && one.p.min >= 1;
        manyPk.forEach(function (pc) {
          addColumn(one.table, {
            name: fkColName(one, many, pc, ''), type: pc.type, sources:pc.sources, nn,
            fk: { table: many.table.name, column: pc.name, group: grp }, note: '1:N ' + rel.name
          });
        });
        addRelAttributes(one.table, rel);
        dedupe(one.table);
        notes.push('1:N 关系「' + rel.name + '」：外键放在「' + one.ent.name + '」（最大基数为 1 的一侧），引用「' + many.ent.name + '」的主键' +
          (oneFolded ? '（单表子实体，外键必须可空）' : (one.p.min >= 1 ? '，且为 NOT NULL / ON DELETE CASCADE' : '，允许为空 / ON DELETE SET NULL')) + '。');
        return;
      }

      // n 元关系
      const jt:Table = {...(linked?{sources:sources(rel)}:{}), name: claimTableName(rel.name), sourceLabel: rel.participants.length + ' 元关系 ' + rel.name, columns: [], uniqueGroups: [] };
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
            name: colName, type: pc.type, sources:pc.sources, pk: true,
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

    /* ---- 5. 语义约束带入逻辑模式说明/警告 ---- */
    if (model.constraints?.length) {
      const targetNames = new Map<string, string>();
      model.entities.forEach(e => targetNames.set(e.id, e.name));
      model.relationships.forEach(r => targetNames.set(r.id, r.name));
      model.isas.forEach(i => targetNames.set(i.id, i.name || 'ISA'));
      const kindLabels: Record<string, [string, string, string]> = {
        inclusion: ['Inclusion (⊆)', 'Inclusione (⊆)', '包含约束 (⊆)'],
        exclusion: ['Exclusion (∩=∅)', 'Esclusione (∩=∅)', '排斥约束 (∩=∅)'],
        equality: ['Equality (=)', 'Uguaglianza (=)', '等价约束 (=)'],
        xor: ['Exclusive-OR (XOR)', 'Esclusivo (XOR)', '互斥选择 (XOR)'],
        total: ['Total coverage', 'Copertura totale', '完全覆盖'],
        identifying: ['Identifying constraint', 'Vincolo identificativo', '标识约束']
      };
      model.constraints.forEach(c => {
        const labels = kindLabels[c.kind] || [c.kind, c.kind, c.kind];
        const kindLabel = tr(labels[2], labels[0], labels[1]);
        const missing = c.targets.filter(id => !targetNames.has(id));
        const resolved = c.targets.filter(id => targetNames.has(id)).map(id => targetNames.get(id)!);
        const cname = (c.name || '').trim() || kindLabel;
        if (missing.length) {
          warnings.push(tr(
            '语义约束「' + cname + '」包含已删除或不存在的目标元素。',
            'Semantic constraint "' + cname + '" references deleted or missing element(s).',
            'Il vincolo semantico "' + cname + '" fa riferimento a elementi eliminati o mancanti.'
          ));
        }
        const extra = c.note ? ' — ' + c.note : '';
        if (c.logical !== false) {
          notes.push(tr(
            '语义约束「' + cname + '」[' + kindLabel + ']：' + (resolved.join(', ') || '—') + extra + '（需在逻辑层通过 CHECK/触发器或应用校验实施）。',
            'Semantic constraint "' + cname + '" [' + kindLabel + ']: ' + (resolved.join(', ') || '—') + extra + ' (enforce via CHECK, trigger, or application logic).',
            'Vincolo semantico "' + cname + '" [' + kindLabel + ']: ' + (resolved.join(', ') || '—') + extra + ' (da verificare tramite CHECK, trigger o logica applicativa).'
          ));
        }
        if (['exclusion', 'xor', 'equality', 'inclusion', 'total'].includes(c.kind) && resolved.length >= 1) {
          warnings.push(tr(
            '跨表约束「' + cname + '」(' + kindLabel + ') 无法仅靠标准外键自动保证。',
            'Cross-table constraint "' + cname + '" (' + kindLabel + ') cannot be enforced by standard FKs alone.',
            'Il vincolo tra tabelle "' + cname + '" (' + kindLabel + ') non può essere garantito solo dalle chiavi esterne.'
          ));
        }
      });
    }

    return { tables: tables, notes: notes, warnings: warnings };
  }

  function identifierRelsNote(store:Flags, relId:string) {
    store[relId] = true;
  }
  return {checks,build}
}

export function analyzeIsaStrategy(model:Model,isa:Isa,strategy:IsaStrategy,t:Translate=defaultLangTr):IsaStrategyAnalysis{
  const entities=new Map((model.entities||[]).map(e=>[e.id,e]))
  const parent=isa.parentId?entities.get(isa.parentId):undefined
  const children=(isa.childIds||[]).map(cid=>entities.get(cid)).filter((e):e is Entity=>!!e&&e.id!==isa.parentId)
  const tot=isa.totality==='p'?'p':'t'
  const exc=isa.exclusivity==='o'?'o':'e'
  const code=tot+','+exc
  const childSet=new Set(children.map(c=>c.id))
  const parentName=parent?.name||t('(missing parent)','(padre mancante)','（缺少父实体）')
  const childNames=children.map(c=>c.name)
  const parentTable=ident(parentName)
  const childTables=children.map(c=>ident(c.name))

  function leafColNames(ent:Entity,withKey=false){
    const out:string[]=[]
    for(const a of ent.attributes||[]){
      if(a.multi||(a.derived&&!a.derived.stored))continue
      if(a.composite||a.children?.length){
        for(const c of fields(a.children||[])){
          if(c.children?.length||c.composite||c.multi||(c.derived&&!c.derived.stored))continue
          out.push(ident(a.name+'_'+c.name)+(withKey&&c.key?' (PK)':''))
        }
      }else out.push(ident(a.name)+(withKey&&a.key?' (PK)':''))
    }
    return out
  }
  const parentCols=parent?leafColNames(parent,true):[]
  const childColList=children.flatMap(c=>leafColNames(c).map(col=>c.name+'.'+col))
  const parentRels=(model.relationships||[]).filter(r=>parent&&r.participants.some(p=>p.entityId===parent.id))
  const childRels=(model.relationships||[]).filter(r=>r.participants.some(p=>childSet.has(p.entityId)))

  if(!parent||!children.length){
    return {
      strategy,code,applicable:false,severity:'err',
      summary:t('Set a parent entity and at least one child entity to analyze ISA translation.','Imposta un’entità padre e almeno una figlia per analizzare la traduzione ISA.','请先设置父实体和至少一个子实体以分析 ISA 映射策略。'),
      tableDelta:0,resultingTables:[],removedTables:[],addedColumns:[],pkFkChanges:[],
      nullRisk:t('N/A','N/D','不适用'),redundancyRisk:t('N/A','N/D','不适用'),
      unpreservedConstraints:[],
      warnings:[t('Incomplete ISA: missing parent or child entities.','ISA incompleta: mancano padre o figlie.','ISA 不完整：缺少父实体或子实体。')]
    }
  }

  if(strategy==='parent-child'){
    const unpreserved:string[]=[]
    if(tot==='t')unpreserved.push(t('Totality (t): FKs alone cannot guarantee every '+parentName+' row exists in at least one child table.','Totalità (t): le sole FK non garantiscono che ogni riga di '+parentName+' compaia in almeno una figlia.','全参与 (t)：仅靠外键无法保证每条 '+parentName+' 记录至少出现在一个子表中。'))
    if(exc==='e')unpreserved.push(t('Exclusivity (e): FKs alone cannot prevent the same '+parentName+' PK from appearing in multiple child tables.','Esclusività (e): le sole FK non impediscono alla stessa PK di '+parentName+' di comparire in più figlie.','排他 (e)：仅靠外键无法阻止同一 '+parentName+' 主键同时出现在多个子表中。'))
    if(!unpreserved.length)unpreserved.push(t('None beyond referential integrity (partial + overlapping matches default FK semantics).','Nessuno oltre all’integrità referenziale (p,o corrisponde alla semantica FK standard).','除参照完整性外无未保留约束（p,o 与标准外键语义一致）。'))
    return {
      strategy,code,applicable:true,severity:'ok',
      summary:t('One table for '+parentName+' and one table per subtype ('+childNames.join(', ')+'). Works for all (t/p, e/o).','Una tabella per '+parentName+' e una per ciascun sottotipo ('+childNames.join(', ')+'). Valida per tutti i casi (t/p, e/o).','一表一类：保留父表 '+parentName+' 与各子表（'+childNames.join('、')+'），适用于所有 (t/p, e/o) 组合。'),
      tableDelta:0,
      resultingTables:[parentTable,...childTables],
      removedTables:[],
      addedColumns:childTables.map(ct=>ct+'.<PK> (PK, FK → '+parentTable+')'),
      pkFkChanges:[t('Each child table inherits '+parentName+' PK as (PK, FK → '+parentTable+').','Ogni sottotabella eredita la PK di '+parentName+' come (PK, FK → '+parentTable+').','每个子表继承 '+parentName+' 主键作为 (PK, FK → '+parentTable+')。')],
      nullRisk:t('Low — subtype attributes stay in their own tables.','Basso — gli attributi specifici restano nelle proprie tabelle.','低 — 子类属性留在各自子表中，不会产生空值稀疏。'),
      redundancyRisk:t('None — parent attributes are stored once in '+parentTable+'.','Nessuna — gli attributi del padre sono memorizzati una sola volta in '+parentTable+'.','无 — 父实体属性只在 '+parentTable+' 中存储一份。'),
      unpreservedConstraints:unpreserved,
      warnings:[]
    }
  }

  if(strategy==='single-table'){
    const disc=ident(util.lowerFirst(parentName)+'_type')
    const flags=children.map(c=>ident('is_'+util.lowerFirst(c.name)))
    const addedColumns=exc==='e'
      ?[disc+(tot==='t'?' (VARCHAR, NOT NULL)':' (VARCHAR, NULL)'),...childColList]
      :[...flags.map(f=>f+' (BOOLEAN)'),...childColList]
    const pkFkChanges=[t('Single table '+parentTable+' keeps parent PK; child tables ('+childTables.join(', ')+') are eliminated.','Una sola tabella '+parentTable+' mantiene la PK del padre; le sottotabelle ('+childTables.join(', ')+') sono eliminate.','合并为单表 '+parentTable+' 保留父表主键；消除子表（'+childTables.join('、')+'）。')]
    const warnings:string[]=[]
    if(childRels.length){
      const rNames=childRels.map(r=>r.name).join(', ')
      pkFkChanges.push(t('Relationships targeting subtypes ('+rNames+') redirect FKs to '+parentTable+' (nullable when stored on '+parentTable+').','Le relazioni sui sottotipi ('+rNames+') reindirizzano le FK su '+parentTable+' (nullable se poste su '+parentTable+').','指向子实体的关系（'+rNames+'）外键重定向到父表 '+parentTable+'（落在父表上的外键必须可空）。'))
      warnings.push(t('Subtype relationships ('+rNames+') lose subtype-level FK targeting and rely on discriminator checks.','Le relazioni dei sottotipi ('+rNames+') perdono il targeting FK specifico e dipendono dal discriminatore.','子实体关系（'+rNames+'）重定向到父表后，外键本身无法限定只引用特定子类。'))
    }
    if(childColList.length){
      warnings.push(t('NULL sparsity: '+childColList.length+' subtype attribute(s) become nullable in '+parentTable+'.','Sparsità NULL: '+childColList.length+' attributi di sottotipo diventano nullable in '+parentTable+'.','空值风险：'+childColList.length+' 个子类属性合并入 '+parentTable+' 后必须允许为 NULL。'))
    }
    const unpreserved:string[]=[]
    if(exc==='e'){
      unpreserved.push(t('CHECK constraint needed so '+disc+' matches non-NULL subtype columns'+(tot==='t'?' and stays within valid subtype values.':' (or NULL for parent-only rows).'),
        'Serve un vincolo CHECK affinché '+disc+' sia coerente con le colonne non NULL dei sottotipi'+(tot==='t'?' e nei valori ammessi.':' (o NULL per istanze solo padre).'),
        '需要 CHECK 约束确保 '+disc+' 与非空子类列匹配'+(tot==='t'?' 且取值限定在子类集合内。':'（仅父实体实例时为 NULL）。')))
    }else{
      unpreserved.push(t('CHECK constraint needed to align subtype columns with '+flags.join(', ')+(tot==='t'?' and require at least one flag TRUE (totality).':'.'),
        'Serve un vincolo CHECK per allineare le colonne dei sottotipi con '+flags.join(', ')+(tot==='t'?' e richiedere almeno un flag TRUE (totalità).':'.'),
        '需要 CHECK 约束对齐子类列与标志位 '+flags.join('、')+(tot==='t'?'，且至少一个标志为 TRUE（全参与）。':'。')))
    }
    return {
      strategy,code,applicable:true,severity:warnings.length?'warn':'ok',
      summary:t('Fold all subtypes into '+parentTable+' with '+(exc==='e'?'discriminator '+disc:'boolean flags '+flags.join(', '))+'.','Accorpa tutti i sottotipi in '+parentTable+' con '+(exc==='e'?'discriminatore '+disc:'flag booleani '+flags.join(', '))+'.','单表映射：将所有子实体合并进 '+parentTable+'，并添加'+(exc==='e'?'区分列 '+disc:'布尔标志 '+flags.join('、'))+'。'),
      tableDelta:-children.length,
      resultingTables:[parentTable],
      removedTables:childTables,
      addedColumns,
      pkFkChanges,
      nullRisk:childColList.length||childRels.length
        ?t('High — '+childColList.length+' subtype column(s) and subtype FKs in '+parentTable+' must be nullable.','Alto — '+childColList.length+' colonne dei sottotipi e relative FK in '+parentTable+' devono essere nullable.','高 — '+parentTable+' 中有 '+childColList.length+' 个子类属性及子类外键必须允许为 NULL。')
        :t('Low — subtypes have no extra attributes.','Basso — i sottotipi non hanno attributi aggiuntivi.','低 — 子实体没有额外属性。'),
      redundancyRisk:t('None — each instance is stored in one row of '+parentTable+'.','Nessuna — ogni istanza è salvata in una sola riga di '+parentTable+'.','无 — 每个实体实例只存一行记录。'),
      unpreservedConstraints:unpreserved,
      warnings
    }
  }

  // Strategy C: concrete-subtypes
  const applicable=tot==='t'&&exc==='e'
  const severity:IsaStrategyAnalysis['severity']=tot==='p'?'err':exc==='o'?'warn':'ok'
  const warnings:string[]=[]
  const unpreserved:string[]=[]
  if(tot==='p'){
    warnings.push(t('Not applicable for partial (p): removing '+parentTable+' makes it impossible to store '+parentName+'-only instances!','Non applicabile per parziale (p): rimuovere '+parentTable+' impedisce di salvare istanze solo '+parentName+'!','不适用于部分泛化 (p)：删除父表 '+parentTable+' 后将无法存储仅属于 '+parentName+' 的实例！'))
    unpreserved.push(t('Partiality (p) violated: parent-only instances have no table.','Parzialità (p) violata: le istanze solo padre non hanno tabella.','破坏部分参与 (p)：仅父实体实例无处存储。'))
  }
  if(exc==='o'){
    warnings.push(t('High warning for overlapping (o): instances belonging to multiple subtypes duplicate '+parentName+' attributes across child tables!','Avviso critico per sovrapposta (o): le istanze in più sottotipi duplicano gli attributi di '+parentName+' tra le tabelle figlie!','重叠泛化 (o) 高风险：同时属于多个子类的实例会在各子表间重复存储 '+parentName+' 属性并引发更新异常！'))
    unpreserved.push(t('Overlapping (o) redundancy: parent attributes are duplicated across child tables with no single source of truth.','Ridondanza sovrapposta (o): gli attributi del padre sono duplicati senza una fonte unica.','重叠 (o) 导致数据冗余与跨表一致性缺失。'))
  }
  unpreserved.push(t('Global PK uniqueness across sibling tables ('+childTables.join(', ')+') cannot be enforced by per-table PK constraints alone.','L’univocità globale della PK tra ('+childTables.join(', ')+') non è garantita dalle sole PK locali.','各子表（'+childTables.join('、')+'）各自的主键无法自动保证全局主键唯一。'))
  const pkFkChanges=[t('Parent table '+parentTable+' removed; parent PK and attributes copied into each concrete table ('+childTables.join(', ')+') with no ISA FK.','Tabella padre '+parentTable+' rimossa; PK e attributi del padre copiati in ogni sottotabella ('+childTables.join(', ')+') senza FK ISA.','删除父表 '+parentTable+'，将父表主键与属性下沉复制到各具体子表（'+childTables.join('、')+'），不再生成 ISA 外键。')]
  if(parentRels.length){
    const rNames=parentRels.map(r=>r.name).join(', ')
    pkFkChanges.push(t('Relationships on '+parentName+' ('+rNames+') are redirected/duplicated across each concrete child table.','Le relazioni su '+parentName+' ('+rNames+') vengono reindirizzate/replicate su ciascuna sottotabella concreta.','父实体 '+parentName+' 的关系（'+rNames+'）需重定向或拆分为各具体子表的外键/关联表。'))
    warnings.push(t('Parent relationships ('+rNames+') require per-subtype FKs or separate junction tables.','Le relazioni del padre ('+rNames+') richiedono FK per sottotipo o tabelle associative separate.','父实体关系（'+rNames+'）需要多态外键或按子表拆分的关联表。'))
  }
  return {
    strategy,code,applicable,severity,
    summary:applicable
      ?t('Remove '+parentTable+' and push its attributes + PK down into '+childTables.join(', ')+' (ideal for total + exclusive).','Rimuovi '+parentTable+' e copia attributi + PK in '+childTables.join(', ')+' (ideale per totale + esclusiva).','下沉到具体子表：移除 '+parentTable+'，将父属性与主键下沉到 '+childTables.join('、')+'（适用于全参与且排他 t,e）。')
      :t('Unsafe for ('+code+'): review warnings before removing '+parentTable+'.','Non sicura per ('+code+'): controlla gli avvisi prima di rimuovere '+parentTable+'.','对 ('+code+') 存在语义风险：移除 '+parentTable+' 前请仔细核对警告。'),
    tableDelta:-1,
    resultingTables:childTables,
    removedTables:[parentTable],
    addedColumns:parentCols.length?parentCols.map(col=>col+' → '+childTables.join(', ')):['id (PK) → '+childTables.join(', ')],
    pkFkChanges,
    nullRisk:t('Low — each concrete table holds only applicable attributes.','Basso — ogni tabella concreta contiene solo attributi pertinenti.','低 — 每个具体子表只存放自身和继承属性。'),
    redundancyRisk:exc==='o'
      ?t('High — overlapping instances duplicate all '+parentName+' attributes across multiple tables.','Alta — le istanze sovrapposte duplicano tutti gli attributi di '+parentName+' in più tabelle.','高 — 重叠实例会在多张子表中重复存储全部 '+parentName+' 属性。')
      :t('Low — exclusive (e) prevents cross-table instance duplication (schema columns repeat per subtype).','Bassa — esclusiva (e) evita duplicazioni di istanze (solo la definizione colonne si ripete).','低 — 排他约束 (e) 避免同一实例跨表重复（仅列定义在各子表重复）。'),
    unpreservedConstraints:unpreserved,
    warnings
  }
}

export function checkModel(model:Model){return analyze(model).checks(model)}
export function buildSchema(model:Model,linked=false){return analyze(model).build(model,linked)}
export {inferType,guessType}
if(typeof window!=='undefined'){
  Object.assign(window,{ERSCHEMA:{
    checks:checkModel,
    build:buildSchema,
    analyzeIsaStrategy,
    inferType,guessType
  }})
}
