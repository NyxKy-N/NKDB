import {analyzeMapping} from './er-isa-analysis'
import {guessType,inferType} from './field-type'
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
  fk?:{table:string,column:string,group:string,onDelete?:string,onUpdate?:string}|null
}
type Table={
  sources?:Source[],
  name:string,sourceLabel:string,columns:Column[],uniqueGroups:(string|Column)[][],checks?:string[],entityId?:string,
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
    const isKey=(f:Field)=>!!(f.key||(ent.weak&&f.partial));
    (ent.attributes || []).forEach(function (a) {
      if (a.multi) return;
      if (a.composite || (a.children && a.children.length)) {
        const kids = fields(a.children || []).filter(function (c) {
          return !c.children?.length && !c.composite && !c.multi;
        });
        const keyed = kids.filter(function (c) { return isKey(c) && !(c.derived && !c.derived.stored); });
        if (keyed.length) out.push(...keyed);
        else if (isKey(a)) out.push(...kids.filter(function (c) { return !(c.derived && !c.derived.stored); }));
      } else if (isKey(a) && !(a.derived && !a.derived.stored)) {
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
  type OwnerRef = { rel: Relation, owner: Entity, ownerPart: Relation['participants'][number], partialMin: boolean, badMax?: boolean };
  function weakDependsOn(model:Model, ownerId:string, targetId:string, seen:Flags):boolean {
    seen = seen || {};
    if (!ownerId || seen[ownerId]) return false;
    if (ownerId === targetId) return true;
    seen[ownerId] = true;
    const owner = getEntity(ownerId);
    if (!owner || !owner.weak) return false;
    const explicit = model.relationships.filter(r => r.identifying === true && r.participants.some(p => p.entityId === owner.id));
    if (explicit.length) {
      for (const rel of explicit) {
        for (const p of rel.participants) {
          if (p.entityId === owner.id) continue;
          if (weakDependsOn(model, p.entityId, targetId, seen)) return true;
        }
      }
      return false;
    }
    for (let i = 0; i < model.relationships.length; i += 1) {
      const rel = model.relationships[i];
      if (rel.identifying === false) continue;
      const mine = rel.participants.find(function (p) { return p.entityId === owner.id; });
      if (!mine || mine.max !== '1') continue;
      const others = rel.participants.filter(function (p) { return p.entityId !== owner.id; });
      if (others.length !== 1) continue;
      if (weakDependsOn(model, others[0].entityId, targetId, seen)) return true;
    }
    return false;
  }
  /** 找出弱实体的全部标识关系所有者（支持显式 identifying、多所有者与多元标识关系，未显式指定时回退传统单所有者规则） */
  function findOwners(model:Model, ent:Entity):OwnerRef[] {
    const explicit:OwnerRef[] = [];
    for (let i = 0; i < model.relationships.length; i += 1) {
      const rel = model.relationships[i];
      if (rel.identifying !== true) continue;
      const mine = rel.participants.find(p => p.entityId === ent.id);
      if (!mine) continue;
      const others = rel.participants.filter(p => p.entityId !== ent.id);
      for (const op of others) {
        const owner = getEntity(op.entityId);
        if (!owner || owner.id === ent.id) continue;
        if (weakDependsOn(model, owner.id, ent.id, {})) continue;
        explicit.push({ rel, owner, ownerPart: op, partialMin: mine.min < 1, badMax: mine.max !== '1' });
      }
    }
    if (explicit.length) return explicit;
    let fallback:OwnerRef | null = null;
    for (let i = 0; i < model.relationships.length; i += 1) {
      const rel = model.relationships[i];
      if (rel.identifying === false) continue;
      const mine = rel.participants.find(function (p) { return p.entityId === ent.id; });
      if (!mine || mine.max !== '1') continue;
      const others = rel.participants.filter(function (p) { return p.entityId !== ent.id; });
      if (others.length !== 1) continue;
      const owner = getEntity(others[0].entityId);
      if (!owner || owner.id === ent.id) continue;
      if (weakDependsOn(model, owner.id, ent.id, {})) continue;
      if (mine.min >= 1) return [{ rel, owner, ownerPart: others[0], partialMin: false }];
      if (!fallback) fallback = { rel, owner, ownerPart: others[0], partialMin: true };
    }
    return fallback ? [fallback] : [];
  }
  function weakDepth(model:Model, id:string, seen:Flags=Object.create(null)):number {
    seen = seen || {};
    if (seen[id]) return 0;
    seen[id] = true;
    const ent = getEntity(id);
    if (!ent || !ent.weak) return 0;
    const owners = findOwners(model, ent);
    if (!owners.length) return 1;
    let maxD = 0;
    for (const ow of owners) {
      const d = weakDepth(model, ow.owner.id, { ...seen });
      if (d > maxD) maxD = d;
    }
    return 1 + maxD;
  }

  /** 生成当前界面语言的一句话（检查提示/重构笔记用，避免碎片翻译） */
  function tr(zh:string, en:string, it:string) {
    return defaultLangTr(en, it, zh);
  }

  function findEffectiveKeyAttr(ent:Entity, attrId:string, seen=new Set<string>()):Field|null {
    if (!ent || seen.has(ent.id)) return null;
    seen.add(ent.id);
    const direct = findAttrById(ent, attrId);
    if (direct && (direct.key || (ent.weak && direct.partial)) && !direct.multi) return direct;
    if (ent.weak) {
      for (const ow of findOwners(source, ent)) {
        const fromOwner = findEffectiveKeyAttr(ow.owner, attrId, seen);
        if (fromOwner) return fromOwner;
      }
    } else if (parents[ent.id]) {
      const par = getEntity(parents[ent.id]);
      if (par) {
        const fromParent = findEffectiveKeyAttr(par, attrId, seen);
        if (fromParent) return fromParent;
      }
    }
    for (const f of ent.fks || []) {
      const refEnt = getEntity(f.refEntityId);
      if (!refEnt) continue;
      const fromFk = findEffectiveKeyAttr(refEnt, attrId, seen);
      if (fromFk) return fromFk;
    }
    return null;
  }

  /** 有效外键：引用的实体/属性存在且是被引用实体的主键（含继承/弱实体主键），关系存在且包含双方 */
  function validFks(ent:Entity) {
    const out:Reference[] = [];
    (ent.fks || []).forEach(function (f) {
      const target = getEntity(f.refEntityId);
      if (!target) return;
      const ref = findAttrById(target, f.refAttrId) || findEffectiveKeyAttr(target, f.refAttrId);
      if (!ref || (!ref.key && !(target.weak && ref.partial)) || ref.multi) return;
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
  function checks(model:Model,translate:Translate=defaultLangTr) {
    const tr=(zh:string,en:string,it:string)=>translate(en,it,zh)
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
      const label = ent.name || tr('（未命名实体）','(unnamed entity)','(entità senza nome)');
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
        if (pm[ent.id]) {
          warn(tr(
            '实体「' + label + '」同时是弱实体和 ISA 子实体，主键继承存在语义冲突（将优先按弱实体处理）。',
            'Entity "' + label + '" is both a weak entity and an ISA subtype; PK inheritance conflicts (treated as weak entity).',
            'L’entità "' + label + '" è sia debole che sottotipo ISA; conflitto sull’ereditarietà della PK (trattata come entità debole).'
          ), target);
        }
        const owners = findOwners(model, ent);
        if (!owners.length) {
          err('弱实体「' + label + '」缺少标识关系：应通过最大基数为 1 的关系连接到所有者实体。', target);
        } else {
          for (const ow of owners) {
            if (ow.badMax) {
              warn(tr(
                '弱实体「' + label + '」在标识关系「' + (ow.rel.name || tr('（未命名关系）','(unnamed relationship)','(relazione senza nome)')) + '」中的最大基数不是 1，建议设为 (1,1)。',
                'Weak entity "' + label + '" has max ≠ 1 in identifying relationship "' + (ow.rel.name || 'unnamed') + '"; set cardinality to (1,1).',
                'L’entità debole "' + label + '" ha cardinalità massima ≠ 1 nella relazione identificativa "' + (ow.rel.name || '') + '".'
              ), target);
            }
            if (ow.partialMin) {
              warn('弱实体「' + label + '」的标识关系「' + (ow.rel.name || tr('（未命名关系）','(unnamed relationship)','(relazione senza nome)')) + '」最小基数为 0，建议改为 (1,1) 以表示必须依附于所有者实体。', target);
            }
            const ownerIsa = model.isas.find(i => i.parentId === ow.owner.id && (i.childIds || []).some(cid => cid !== ow.owner.id && !!getEntity(cid)));
            if (ownerIsa && isaStrategyOf(ownerIsa) === 'concrete-subtypes') {
              warn(tr(
                '弱实体「' + label + '」的所有者「' + ow.owner.name + '」采用「下沉到具体子表」策略，弱实体无法直接继承单一所有者外键。',
                'Weak entity "' + label + '" has owner "' + ow.owner.name + '" using concrete-subtypes; it cannot inherit a single identifying FK from an eliminated parent table.',
                'L’entità debole "' + label + '" dipende dal proprietario "' + ow.owner.name + '" con strategia a sottotipi concreti; impossibile ereditare una singola FK identificativa.'
              ), target);
            }
          }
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
      const label = rel.name || tr('（未命名关系）','(unnamed relationship)','(relazione senza nome)');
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
        if (a.key && (a.multi || (!a.nocard && (a.min ?? 0) === 0))) {
          warn(tr(
            '关系键属性「' + label + '.' + a.name + '」必须为必填单值属性 (1,1)。',
            'Relationship key attribute "' + label + '.' + a.name + '" must be required and single-valued (1,1).',
            'L’attributo chiave della relazione "' + label + '.' + a.name + '" deve essere obbligatorio e monovalore (1,1).'
          ), { ...target, attrId: a.id });
        }
      });
      if (rel.identifying === true && !rel.participants.some(p => getEntity(p.entityId)?.weak)) {
        warn(tr(
          '关系「' + label + '」标记为标识关系，但未连接任何弱实体。',
          'Relationship "' + label + '" is marked identifying but has no weak entity participant.',
          'La relazione "' + label + '" è contrassegnata come identificativa ma non collega alcuna entità debole.'
        ), target);
      }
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
        if (m1 === '1' && m2 === '1' && rel.mapping === 'merge' && (rel.participants[0].min === 0 || rel.participants[1].min === 0)) {
          warn(tr(
            '1:1 关系「' + label + '」启用了单表合并，但存在可选参与端 (min=0)，合并后被合并实体的列需允许为 NULL。',
            '1:1 relationship "' + label + '" uses single-table merge with an optional side (min=0); merged columns will be nullable.',
            'La relazione 1:1 "' + label + '" usa la fusione in tabella unica con un lato opzionale (min=0); le colonne unite saranno nullable.'
          ), target);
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

    const isasByParentCheck = new Map<string, Isa[]>();
    model.isas.forEach(i => {
      if (!i.parentId || !getEntity(i.parentId)) return;
      if (!(i.childIds || []).some(cid => cid !== i.parentId && !!getEntity(cid))) return;
      const list = isasByParentCheck.get(i.parentId) || [];
      list.push(i);
      isasByParentCheck.set(i.parentId, list);
    });
    isasByParentCheck.forEach((group, pid) => {
      if (group.length <= 1) return;
      const concrete = group.filter(i => isaStrategyOf(i) === 'concrete-subtypes');
      if (!concrete.length) return;
      const parent = getEntity(pid);
      const pname = parent?.name || pid;
      concrete.forEach(isa => {
        warn(tr(
          '父实体「' + pname + '」拥有多个正交 ISA 组，使用「下沉到具体子表」无法干净地消除父表；建议改用「父表 + 子表」或「单表映射」。',
          'Parent entity "' + pname + '" has multiple orthogonal ISA groups; concrete-subtypes cannot cleanly eliminate the parent table (prefer parent-child or single-table).',
          'L’entità padre "' + pname + '" ha più gruppi ISA ortogonali; i sottotipi concreti non possono eliminare la tabella padre in modo pulito.'
        ), { ntype: 'isa', id: isa.id });
      });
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
    const virtual=(f:Field)=>!!(f.derived&&!f.derived.stored)
    const isAttrRequired=(f:Field)=>!!(f.nocard||(f.min??1)>=1)
    const VALID_FK_ACTIONS=new Set(['CASCADE','SET NULL','RESTRICT','NO ACTION','SET DEFAULT'])
    function sqlLit(s:string){return "'"+String(s).replace(/[\r\n\0]/g,' ').replace(/'/g,"''")+"'"}
    function addCheck(table:Table,expr:string){
      const clean=expr.trim()
      if(!clean)return
      if(!table.checks)table.checks=[]
      if(!table.checks.includes(clean))table.checks.push(clean)
    }
    function resolveFkActions(rel:Relation,defaultDel:string,defaultUpd='CASCADE',isNn=false){
      const onDelete=rel.onDelete&&VALID_FK_ACTIONS.has(rel.onDelete)?rel.onDelete:defaultDel
      const onUpdate=rel.onUpdate&&VALID_FK_ACTIONS.has(rel.onUpdate)?rel.onUpdate:defaultUpd
      if(isNn&&onDelete==='SET NULL'){
        warnings.push(tr(
          '关系「'+rel.name+'」配置了 ON DELETE SET NULL，但生成的外键列为 NOT NULL 或主键。',
          'Relationship "'+rel.name+'" sets ON DELETE SET NULL on a NOT NULL or PK foreign key column.',
          'La relazione "'+rel.name+'" imposta ON DELETE SET NULL su una colonna FK NOT NULL o PK.'
        ))
      }
      return {onDelete,onUpdate}
    }
    const fkRelMap=new WeakMap<Column,string>()
    type PendingRelMv={ownerTable:Table,rel:Relation,attr:Field,pathName:string,dotPath:string,pushed:boolean}
    const pendingRelMultivalued:PendingRelMv[]=[]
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
      table.columns.forEach(function (c) {
        const oldName = c.name;
        let name = oldName; let i = 2;
        while (seen[name.toLowerCase()]) { name = oldName + '_' + i; i += 1; }
        seen[name.toLowerCase()] = true;
        c.name = name;
      });
      if (Array.isArray(table.uniqueGroups)) {
        table.uniqueGroups = table.uniqueGroups.map(function (grp) {
          return grp.map(function (item) {
            return (item && typeof item === 'object') ? item.name : item;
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

    /** 实体自身属性（不含多值），复合属性展开并逐层传播必填约束 */
    function entityColumns(ent:Entity) {
      const cols:{id:string,name:string,type:string,key:boolean,nn:boolean,fromComposite?:string,note:string}[] = [];
      const isKey=(f:Field)=>!!(f.key||(ent.weak&&f.partial));
      ent.attributes.forEach(function (a) {
        if (a.multi||virtual(a)) return;
        const topReq = isAttrRequired(a);
        if (a.composite || (a.children && a.children.length)) {
          const startIdx = cols.length;
          function flatten(c:Field,path:string,parentReq:boolean){
            if(virtual(c)||c.multi)return
            const name=path+'_'+c.name
            const req=parentReq&&isAttrRequired(c)
            if(c.children?.length){
              for(const child of c.children)flatten(child,name,req)
            }else if(!c.composite) {
              cols.push({
                id:c.id,name:ident(name),type:inferType(c.name,c.type),key:isKey(c),
                nn:req,fromComposite:a.name,note:req?'':'可选 (0,1)'
              })
            }
          }
          for(const child of a.children||[])flatten(child,a.name,topReq)
          // Backward compatibility: legacy projects with composite parent key=true and no keyed child
          if (isKey(a) && cols.length > startIdx && !cols.slice(startIdx).some(c => c.key)) {
            for (let i = startIdx; i < cols.length; i += 1) {
              cols[i].key = true;
              cols[i].nn = true;
              cols[i].note = '';
            }
          }
          if (!(a.children || []).length) {
            warnings.push('复合属性「' + ent.name + '.' + a.name + '」没有子属性，已忽略。');
          }
        } else {
          cols.push({
            id:a.id,name: ident(a.name), type: inferType(a.name, a.type),
            key: isKey(a), nn: topReq, note: topReq ? '' : '可选 (0,1)'
          });
        }
      });
      return cols;
    }

    function addColumn(table:Table, col:Column, relId?:string) {
      const rec:Column = {
        name: ident(col.name), type: col.type || 'VARCHAR(255)',
        pk: !!col.pk, nn: !!col.nn, uniq: !!col.uniq,
        fk: col.fk || null, note: col.note || '',...(col.sources?{sources:col.sources}:{})
      };
      if (relId) fkRelMap.set(rec, relId);
      table.columns.push(rec);
      return rec;
    }
    function addRelAttributes(table:Table, rel:Relation, relRequired=true, pushed=false, allowKey=false) {
      const addedKeyCols:Column[] = [];
      rel.attributes.forEach(function (a) {
        if(virtual(a))return
        if (a.multi) {
          pendingRelMultivalued.push({ ownerTable: table, rel, attr: a, pathName: a.name, dotPath: a.name, pushed });
          return;
        }
        const topReq = relRequired && isAttrRequired(a);
        if (a.composite || a.children?.length) {
          if (!(a.children || []).length) {
            warnings.push('复合属性「' + rel.name + '.' + a.name + '」没有子属性，已忽略。');
            return;
          }
          function walkRelComp(node:Field, pathPrefix:string, dotPrefix:string, attrReq:boolean){
            for(const c of node.children||[]){
              if(virtual(c))continue
              const nextPath=pathPrefix+'_'+c.name
              const nextDot=dotPrefix+'.'+c.name
              if(c.multi){
                pendingRelMultivalued.push({ ownerTable: table, rel, attr: c, pathName: nextPath, dotPath: nextDot, pushed });
                continue;
              }
              const nextAttrReq=attrReq&&isAttrRequired(c)
              if(c.children?.length)walkRelComp(c,nextPath,nextDot,nextAttrReq)
              else if(!c.composite){
                const req=relRequired&&nextAttrReq
                const isPk=allowKey&&req&&!!c.key
                const optNote = !nextAttrReq ? '可选 (0,1)' : (!relRequired ? '可选关系属性' : '');
                const rec = addColumn(table, {
                  name: ident(nextPath), sources:sources(c), type: inferType(c.name, c.type),
                  pk: isPk, nn: isPk || req, note: isPk ? '关系键' : (req ? '' : optNote)
                });
                if (isPk) addedKeyCols.push(rec);
              }
            }
          }
          walkRelComp(a, a.name, a.name, isAttrRequired(a));
          return;
        }
        const isPk = allowKey && topReq && !!a.key;
        const optNote = !isAttrRequired(a) ? '可选 (0,1)' : (!relRequired ? '可选关系属性' : '');
        const rec = addColumn(table, {
          name: a.name, sources:sources(a), type: inferType(a.name, a.type),
          pk: isPk, nn: isPk || topReq, note: isPk ? '关系键' : (topReq ? '' : optNote)
        });
        if (isPk) addedKeyCols.push(rec);
      });
      return addedKeyCols;
    }
    function pkColumnsOf(table:Table) { return table.columns.filter(function (c) { return c.pk; }); }

    /* ---- 1. 按父实体与所有者深度排序，逐个实体建表（支持三种 ISA 策略及正交多组 ISA） ---- */
    const pm = parents;
    const notedIsaConstraints:Record<string,boolean> = Object.create(null);
    const notedSingleNull:Record<string,boolean> = Object.create(null);
    const isasByParent = new Map<string, Isa[]>();
    const isaByChild = new Map<string, Isa>();
    model.isas.forEach(function (isa) {
      if (!isa.parentId || !getEntity(isa.parentId)) return;
      const validKids = (isa.childIds || []).filter(cid => cid !== isa.parentId && !!getEntity(cid));
      if (!validKids.length) return;
      const list = isasByParent.get(isa.parentId) || [];
      list.push(isa);
      isasByParent.set(isa.parentId, list);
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
      if (ent.weak) return;
      const root = resolveFoldRoot(ent.id);
      if (root && root.id !== ent.id) {
        foldedIntoRoot.set(ent.id, root);
        foldedChildIds.add(ent.id);
      }
    });
    isasByParent.forEach((group, pid) => {
      if (foldedIntoRoot.has(pid)) return;
      const concrete = group.filter(isa => isaStrategyOf(isa) === 'concrete-subtypes');
      if (!concrete.length) return;
      if (group.length > 1) {
        const parent = getEntity(pid);
        const pname = parent?.name || pid;
        if (concrete.length > 1) {
          warnings.push(tr(
            '父实体「' + pname + '」存在 ' + concrete.length + ' 组正交 ISA 均采用「下沉到具体子表」策略，跨维度实例无法在移除父表后唯一表达；建议改用「父表 + 子表」或「单表映射」。',
            'Parent entity "' + pname + '" has ' + concrete.length + ' orthogonal ISA groups using concrete-subtypes; cross-dimension instances cannot be cleanly represented without a parent table (use parent-child or single-table instead).',
            'L’entità padre "' + pname + '" ha ' + concrete.length + ' gruppi ISA ortogonali con sottotipi concreti; usa padre + figlie o tabella unica.'
          ));
          pushedDownParent.add(pid);
        } else {
          warnings.push(tr(
            '父实体「' + pname + '」还包含其他正交 ISA 组，无法移除父表；使用「下沉到具体子表」的组将回退为「父表 + 子表」以避免悬空外键。',
            'Parent entity "' + pname + '" has other orthogonal ISA groups that require the parent table; concrete-subtypes on this group falls back to parent-child.',
            'L’entità padre "' + pname + '" ha altri gruppi ISA ortogonali che richiedono la tabella padre; questo gruppo ricade su padre + figlie.'
          ));
        }
      } else {
        pushedDownParent.add(pid);
      }
    });
    function concreteLeafIds(entityId:string, seen=new Set<string>()):string[] {
      if (seen.has(entityId)) return [];
      seen.add(entityId);
      if (!pushedDownParent.has(entityId)) return [entityId];
      const group = (isasByParent.get(entityId) || []).filter(i => isaStrategyOf(i) === 'concrete-subtypes');
      if (!group.length) return [entityId];
      const out:string[] = [];
      const added = new Set<string>();
      for (const isa of group) {
        for (const cid of isa.childIds || []) {
          if (cid === entityId || !getEntity(cid)) continue;
          for (const leaf of concreteLeafIds(cid, new Set(seen))) {
            if (!added.has(leaf)) { added.add(leaf); out.push(leaf); }
          }
        }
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
      const existing = new Set(pt.columns.map(c => c.name.toLowerCase()));
      const claimCol = (base:string) => {
        const clean = ident(base);
        if (!existing.has(clean.toLowerCase())) { existing.add(clean.toLowerCase()); return clean; }
        let idx = 2;
        while (existing.has((clean + '_' + idx).toLowerCase())) idx += 1;
        const next = clean + '_' + idx;
        existing.add(next.toLowerCase());
        return next;
      };
      const singleGroups = (isasByParent.get(parent.id) || []).filter(i => isaStrategyOf(i) === 'single-table');
      const groupIdx = singleGroups.indexOf(isa);
      if (exc === 'e') {
        const rawIsaName = (isa.name || '').trim();
        const hasCustomName = !!rawIsaName && !/^isa(\s*\d*)?$/i.test(rawIsaName);
        const baseDisc = groupIdx <= 0
          ? util.lowerFirst(parent.name) + '_type'
          : (hasCustomName
            ? util.lowerFirst(parent.name) + '_' + util.lowerFirst(rawIsaName) + '_type'
            : util.lowerFirst(parent.name) + '_type_' + (groupIdx + 1));
        const disc = claimCol(baseDisc);
        addColumn(pt, {
          name: disc, type: 'VARCHAR(32)', nn: tot === 't',
          note: 'ISA discriminator (' + childNames.join(' | ') + ')'
        });
        const valList = childNames.map(sqlLit).join(', ');
        const checkSql = tot === 't'
          ? disc + ' IN (' + valList + ')'
          : disc + ' IS NULL OR ' + disc + ' IN (' + valList + ')';
        addCheck(pt, checkSql);
        notes.push(tr(
          'ISA 单表映射 (' + code + ')「' + parent.name + '」：子实体（' + childNames.join(', ') + '）合并到父表 ' + pt.name + '，新增区分列 ' + disc + (tot === 't' ? ' (NOT NULL)' : ' (可空)') + '，并生成 CHECK (' + checkSql + ') 约束。',
          'ISA single-table (' + code + ') "' + parent.name + '": merged subtypes (' + childNames.join(', ') + ') into ' + pt.name + ' with discriminator ' + disc + (tot === 't' ? ' (NOT NULL)' : ' (nullable)') + ' and CHECK (' + checkSql + ').',
          'ISA tabella unica (' + code + ') "' + parent.name + '": sottotipi (' + childNames.join(', ') + ') accorpati in ' + pt.name + ' con discriminatore ' + disc + (tot === 't' ? ' (NOT NULL)' : ' (nullable)') + ' e CHECK (' + checkSql + ').'
        ));
      } else {
        const flags:string[] = [];
        validKids.forEach(c => {
          const fname = claimCol('is_' + util.lowerFirst(c.name));
          flags.push(fname);
          addColumn(pt, { name: fname, type: 'BOOLEAN', nn: true, note: 'ISA flag ' + c.name });
        });
        if (tot === 't' && flags.length) {
          addCheck(pt, flags.join(' OR '));
        }
        notes.push(tr(
          'ISA 单表映射 (' + code + ')「' + parent.name + '」：重叠子实体（' + childNames.join(', ') + '）合并到父表 ' + pt.name + '，新增布尔标志列 ' + flags.join(', ') + (tot === 't' ? '，并生成全参与 CHECK (' + flags.join(' OR ') + ')。' : '（全为 false 表示仅父实体实例）。'),
          'ISA single-table (' + code + ') "' + parent.name + '": merged overlapping subtypes (' + childNames.join(', ') + ') into ' + pt.name + ' with boolean flags ' + flags.join(', ') + (tot === 't' ? ' and totality CHECK (' + flags.join(' OR ') + ').' : ' (all false for parent-only instances).'),
          'ISA tabella unica (' + code + ') "' + parent.name + '": sottotipi sovrapposti (' + childNames.join(', ') + ') accorpati in ' + pt.name + ' con flag booleani ' + flags.join(', ') + (tot === 't' ? ' e CHECK di totalità (' + flags.join(' OR ') + ').' : ' (tutti false per istanze solo padre).')
        ));
      }
    }

    const pendingWeak = new Map<string, { ent: Entity, table: Table, owners: { ow: OwnerRef, ownerTableId: string }[], partials: string[] }>();
    const pendingIsa = new Map<string, { ent: Entity, table: Table, parent: Entity }>();
    function hasPendingPk(entityId:string) {
      return !!(tableByEntity[entityId]?._fkPk || pendingWeak.has(entityId) || pendingIsa.has(entityId));
    }
    function emitIsaParentChildNotes(ent:Entity, parent:Entity) {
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
        const concreteIsas = (isasByParent.get(ent.id) || []).filter(i => isaStrategyOf(i) === 'concrete-subtypes');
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
        for (const isa of concreteIsas) {
          const tot = isa.totality === 'p' ? 'p' : 't';
          const exc = isa.exclusivity === 'o' ? 'o' : 'e';
          const code = tot + ',' + exc;
          const validKids = (isa.childIds || []).map(cid => getEntity(cid)).filter((e): e is Entity => !!e && e.id !== ent.id);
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
        // Detect column-name collisions with parent table or any sibling subtype folded into the same root
        const siblingNames = new Map<string, number>();
        for (const [cid, rootEnt] of foldedIntoRoot.entries()) {
          if (rootEnt.id !== foldRoot.id) continue;
          const sib = getEntity(cid);
          if (!sib) continue;
          for (const sc of entityColumns(sib)) {
            const k = sc.name.toLowerCase();
            siblingNames.set(k, (siblingNames.get(k) || 0) + 1);
          }
        }
        const existingInPt = new Set(pt.columns.map(c => c.name.toLowerCase()));
        const mapped = ent.candidateKeys?.length ? new Map<string, Column>() : null;
        const ownKeyCount = cols.filter(c => c.key).length;
        const ownKeyCols: Column[] = [];
        cols.forEach(c => {
          const lower = c.name.toLowerCase();
          const collides = existingInPt.has(lower) || (siblingNames.get(lower) || 0) > 1;
          const colName = collides ? ident(util.lowerFirst(ent.name) + '_' + c.name) : c.name;
          const rec = addColumn(pt, {
            name: colName, type: c.type, sources: sources(fieldMap.get(c.id)!),
            pk: false, nn: false, uniq: !!c.key && ownKeyCount === 1, note: 'ISA ' + ent.name + ' (NULL)'
          });
          existingInPt.add(rec.name.toLowerCase());
          mapped?.set(c.id, rec);
          if (c.key) ownKeyCols.push(rec);
        });
        if (ownKeyCols.length === 1) {
          notes.push(tr(
            'ISA 单表子实体「' + ent.name + '」的键属性「' + ownKeyCols[0].name + '」合并为可空唯一列 ' + ownKeyCols[0].name + '。',
            'Single-table subtype "' + ent.name + '" key "' + ownKeyCols[0].name + '" merged as nullable UNIQUE column ' + ownKeyCols[0].name + '.',
            'La chiave "' + ownKeyCols[0].name + '" del sottotipo "' + ent.name + '" diventa colonna UNIQUE nullable ' + ownKeyCols[0].name + '.'
          ));
        } else if (ownKeyCols.length > 1) {
          pt.uniqueGroups.push(ownKeyCols);
          notes.push(tr(
            'ISA 单表子实体「' + ent.name + '」的复合键（' + ownKeyCols.map(k => k.name).join(', ') + '）合并为可空复合唯一约束 UNIQUE。',
            'Single-table subtype "' + ent.name + '" composite key (' + ownKeyCols.map(k => k.name).join(', ') + ') merged as nullable composite UNIQUE constraint.',
            'La chiave composta (' + ownKeyCols.map(k => k.name).join(', ') + ') del sottotipo "' + ent.name + '" diventa vincolo UNIQUE composto nullable.'
          ));
        }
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
        return result
      }
      const parentId = pm[ent.id];
      const parent = parentId ? getEntity(parentId) : null;
      const pushedAncestors = !ent.weak && parent && pushedDownParent.has(parent.id) ? pushedAncestorChain(ent.id) : [];
      let pkSet = false;

      if (ent.weak) {
        if (parent) {
          warnings.push(tr(
            '实体「' + ent.name + '」同时标记为弱实体和 ISA 子实体，重构时按弱实体处理（忽略 ISA 继承主键）。',
            'Entity "' + ent.name + '" is both weak and an ISA subtype; translated as weak entity (ISA PK inheritance skipped).',
            'L’entità "' + ent.name + '" è sia debole che sottotipo ISA; tradotta come entità debole (ereditarietà PK ISA ignorata).'
          ));
        }
        const owners = findOwners(model, ent);
        const resolvedOwners: { ow: OwnerRef, ownerTableId: string }[] = [];
        for (const ow of owners) {
          const ownerConcreteIds = pushedDownParent.has(ow.owner.id) ? concreteLeafIds(ow.owner.id).filter(id => !!tableByEntity[id]) : [];
          if (pushedDownParent.has(ow.owner.id) && ownerConcreteIds.length !== 1) {
            warnings.push(tr(
              '弱实体「' + ent.name + '」的所有者「' + ow.owner.name + '」采用「下沉到具体子表」策略，无法继承单一标识外键；请改用父表+子表或单表策略。',
              'Weak entity "' + ent.name + '" owner "' + ow.owner.name + '" uses concrete-subtypes (parent table eliminated); cannot inherit a single identifying FK.',
              'Il proprietario "' + ow.owner.name + '" dell’entità debole "' + ent.name + '" usa sottotipi concreti; impossibile ereditare una singola FK identificativa.'
            ));
            continue;
          }
          const ownerTableId = tableByEntity[ow.owner.id] ? ow.owner.id : (ownerConcreteIds.length === 1 ? ownerConcreteIds[0] : '');
          if (ownerTableId && tableByEntity[ownerTableId]) {
            resolvedOwners.push({ ow, ownerTableId });
          }
        }
        if (resolvedOwners.length) {
          const partials = cols.filter(function (c) { return c.key; });
          const anyPending = resolvedOwners.some(x => hasPendingPk(x.ownerTableId));
          if (anyPending) {
            partials.forEach(function (c) { addField(c.id, { name: c.name, type: c.type, pk: true, nn: true, note: '部分键' }); });
            resolvedOwners.forEach(({ ow }) => identifierRelsNote(identifyingRels, ow.rel.id));
            pendingWeak.set(ent.id, { ent, table, owners: resolvedOwners, partials: partials.map(c => c.name) });
            pkSet = true;
          } else {
            resolvedOwners.forEach(({ ow, ownerTableId }) => {
              const ot = tableByEntity[ownerTableId];
              const fks = pkColumnsOf(ot);
              if (!fks.length) {
                warnings.push('所有者实体「' + ow.owner.name + '」没有主键，弱实体「' + ent.name + '」无法继承主键。');
              }
              const prefix = (ow.ownerPart.role && ow.ownerPart.role.trim()) ? ident(ow.ownerPart.role) : util.lowerFirst(ot.name);
              const { onDelete, onUpdate } = resolveFkActions(ow.rel, 'CASCADE', 'CASCADE', true);
              const grp = 'weak:' + ow.rel.id + ':' + ow.ownerPart.id + ':' + ot.name;
              fks.forEach(function (pc) {
                addColumn(table, {
                  name: prefix + '_' + pc.name, type: pc.type, sources: pc.sources, pk: true, nn: true,
                  fk: { table: ot.name, column: pc.name, group: grp, onDelete, onUpdate }, note: '标识关系'
                }, ow.rel.id);
              });
              identifierRelsNote(identifyingRels, ow.rel.id);
            });
            partials.forEach(function (c) { addField(c.id, { name: c.name, type: c.type, pk: true, nn: true, note: '部分键' }); });
            const ownerNames = resolvedOwners.map(x => x.ow.owner.name).join('、');
            notes.push('弱实体「' + ent.name + '」：主键 = 所有者「' + ownerNames + '」主键 + 部分键（' +
              (partials.length ? partials.map(function (c) { return c.name; }).join(', ') : '无') + '）。');
            pkSet = true;
          }
        } else if (!owners.length) {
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
              fk: { table: grandParentTable.name, column: pc.name, group: 'isa:' + grandParentId + ':' + grandParentTable.name, onDelete: 'CASCADE', onUpdate: 'CASCADE' },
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
          const ancPkIds = new Set<string>();
          if (!pkSet) {
            if (ancKeys.length) {
              ancKeys.forEach(c => {
                const rec = addColumn(table, { name: c.name, type: c.type, sources: sources(ancFieldMap.get(c.id)!), pk: true, nn: true, note: '继承自 ' + anc.name });
                ancMapped?.set(c.id, rec);
                ancPkIds.add(c.id);
              });
              pkSet = true;
            } else if (info.hasSurrogate) {
              addColumn(table, { name: 'id', type: 'INT', pk: true, nn: true, note: '代理主键自 ' + anc.name });
              pkSet = true;
            }
          }
          const ancOwnKeyCols: Column[] = [];
          info.cols.forEach(c => {
            if (ancPkIds.has(c.id)) return;
            const isExtraKey = !!c.key;
            const rec = addColumn(table, {
              name: c.name, type: c.type, sources: sources(ancFieldMap.get(c.id)!),
              nn: isExtraKey ? true : c.nn,
              uniq: isExtraKey && ancKeys.length === 1,
              note: '继承自 ' + anc.name + (!isExtraKey && c.note ? ' · ' + c.note : '')
            });
            ancMapped?.set(c.id, rec);
            if (isExtraKey) ancOwnKeyCols.push(rec);
          });
          if (ancOwnKeyCols.length > 1) {
            table.uniqueGroups.push(ancOwnKeyCols);
          }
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
        if (hasPendingPk(parent.id)) {
          pendingIsa.set(ent.id, { ent, table, parent });
          pkSet = true;
        } else {
          const fks = pkColumnsOf(pt);
          fks.forEach(function (pc) {
            addColumn(table, {
              name: pc.name, type: pc.type, sources:pc.sources, pk: true, nn: true,
              fk: { table: pt.name, column: pc.name, group: 'isa:' + parent.id + ':' + pt.name, onDelete: 'CASCADE', onUpdate: 'CASCADE' }, note: '继承自 ' + parent.name
            });
          });
          if (fks.length) {
            pkSet = true;
            emitIsaParentChildNotes(ent, parent);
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
          addField(c.id, { name: c.name, type: c.type, nn: c.nn, note: c.note });
        });
      } else {
        // 已有主键（弱实体 / 子实体）：其余属性全部作为普通列
        const subtypeKeyCount = (parent && !ent.weak) ? cols.filter(c => c.key).length : 0;
        const subtypeKeyCols: Column[] = [];
        cols.forEach(function (c) {
          if (ent.weak && c.key) return;
          if (parent && !ent.weak) {
            const rec = addField(c.id, {
              name: c.name, type: c.type,
              nn: c.key ? true : c.nn,
              uniq: !!c.key && subtypeKeyCount === 1,
              note: c.key ? '' : c.note
            });
            if (c.key) subtypeKeyCols.push(rec);
          } else {
            addField(c.id, { name: c.name, type: c.type, nn: c.nn, note: c.note });
          }
        });
        if (subtypeKeyCols.length === 1) {
          notes.push('ISA 子实体「' + ent.name + '」的原主键「' + subtypeKeyCols[0].name + '」改为唯一约束。');
        } else if (subtypeKeyCols.length > 1) {
          table.uniqueGroups.push(subtypeKeyCols);
          notes.push(tr(
            'ISA 子实体「' + ent.name + '」的原复合主键（' + subtypeKeyCols.map(c => c.name).join(', ') + '）改为复合唯一约束 UNIQUE。',
            'ISA subtype "' + ent.name + '" composite own key (' + subtypeKeyCols.map(c => c.name).join(', ') + ') converted to composite UNIQUE constraint.',
            'La chiave composta (' + subtypeKeyCols.map(c => c.name).join(', ') + ') del sottotipo ISA "' + ent.name + '" diventa vincolo UNIQUE composto.'
          ));
        }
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
      // Ensure single-table ISAs (including orthogonal groups) with 0-attribute children still get their discriminator columns on parent
      const ownIsas = isasByParent.get(ent.id) || [];
      let addedDisc = false;
      for (const ownIsa of ownIsas) {
        if (isaStrategyOf(ownIsa) === 'single-table') {
          ensureSingleTableDiscriminator(ownIsa, ent, table);
          addedDisc = true;
        }
      }
      if (addedDisc) dedupe(table);
    });

    /* ---- 1b. 1:1 单表合并策略（先于关系外键生成，避免其他表产生悬空外键） ---- */
    const mergedRels = new Set<string>();
    model.relationships.forEach(rel => {
      if (rel.mapping !== 'merge' || identifyingRels[rel.id]) return;
      if (rel.participants.length !== 2) return;
      const [p0, p1] = rel.participants;
      if (p0.max !== '1' || p1.max !== '1') return;
      const e0 = getEntity(p0.entityId), e1 = getEntity(p1.entityId);
      if (!e0 || !e1 || e0.id === e1.id) return;
      if (pushedDownParent.has(e0.id) || pushedDownParent.has(e1.id)) return;
      if (hasPendingPk(e0.id) || hasPendingPk(e1.id)) return;
      const t0 = tableByEntity[e0.id], t1 = tableByEntity[e1.id];
      if (!t0 || !t1 || t0 === t1) return;
      // Under (min,max) participation notation: if e0 is (1,1) and e1 is (0,1), e1 is the superset table.
      const keepFirst = !(p0.min >= 1 && p1.min === 0);
      const keepEnt = keepFirst ? e0 : e1;
      const dropEnt = keepFirst ? e1 : e0;
      const tKeep = keepFirst ? t0 : t1;
      const tDrop = keepFirst ? t1 : t0;
      const bothTotal = p0.min >= 1 && p1.min >= 1;
      if (!bothTotal) {
        warnings.push(tr(
          '1:1 合并「' + rel.name + '」存在可选参与端，被合并实体「' + dropEnt.name + '」的列在 ' + tKeep.name + ' 中均设为可空。',
          '1:1 merge "' + rel.name + '" has an optional side; columns folded from "' + dropEnt.name + '" into ' + tKeep.name + ' are nullable.',
          'Fusione 1:1 "' + rel.name + '" con lato opzionale: le colonne di "' + dropEnt.name + '" in ' + tKeep.name + ' sono nullable.'
        ));
      }
      const existingLower = new Set(tKeep.columns.map(c => c.name.toLowerCase()));
      const colRename = new Map<string, Column>();
      const dropPks = pkColumnsOf(tDrop);
      const foldedPkCols: Column[] = [];
      tDrop.columns.forEach(c => {
        const collides = existingLower.has(c.name.toLowerCase());
        const nextName = collides ? ident(util.lowerFirst(dropEnt.name) + '_' + c.name) : c.name;
        const isOldPk = !!c.pk;
        const rec = addColumn(tKeep, {
          name: nextName,
          type: c.type,
          sources: c.sources,
          pk: false,
          nn: bothTotal && (isOldPk || !!c.nn),
          uniq: isOldPk ? dropPks.length === 1 : !!c.uniq,
          fk: c.fk ? { ...c.fk } : null,
          note: c.note || ('1:1 合并自 ' + dropEnt.name)
        });
        existingLower.add(rec.name.toLowerCase());
        colRename.set(c.name, rec);
        if (isOldPk) foldedPkCols.push(rec);
      });
      if (foldedPkCols.length > 1) {
        tKeep.uniqueGroups.push(foldedPkCols);
      }
      for (const ug of tDrop.uniqueGroups || []) {
        const mappedGrp = ug.map(item => {
          const oldName = typeof item === 'string' ? item : item.name;
          return colRename.get(oldName) || oldName;
        });
        if (mappedGrp.length) tKeep.uniqueGroups.push(mappedGrp);
      }
      for (const chk of tDrop.checks || []) addCheck(tKeep, chk);
      addRelAttributes(tKeep, rel, bothTotal);
      tKeep.sourceLabel = '1:1 合并 (' + keepEnt.name + ' + ' + dropEnt.name + ')';
      dedupe(tKeep);
      for (const eid of Object.keys(tableByEntity)) {
        if (tableByEntity[eid] === tDrop) tableByEntity[eid] = tKeep;
      }
      const dropIdx = tables.indexOf(tDrop);
      if (dropIdx >= 0) tables.splice(dropIdx, 1);
      tables.forEach(t => {
        t.columns.forEach(c => {
          if (c.fk && c.fk.table === tDrop.name) {
            c.fk.table = tKeep.name;
            const moved = colRename.get(c.fk.column);
            if (moved) c.fk.column = moved.name;
          }
        });
      });
      mergedRels.add(rel.id);
      notes.push(tr(
        '1:1 关系「' + rel.name + '」采用单表合并策略：将「' + dropEnt.name + '」合并入 ' + tKeep.name + '（原主键保留为 UNIQUE 约束）。',
        '1:1 relationship "' + rel.name + '" merged "' + dropEnt.name + '" into unified table ' + tKeep.name + ' (preserving folded PK as UNIQUE).',
        'Relazione 1:1 "' + rel.name + '": "' + dropEnt.name + '" fusa nella tabella unica ' + tKeep.name + ' (PK precedente mantenuta come UNIQUE).'
      ));
    });

    /* ---- 2. 关系 -> 外键 / 关联表（延后引用尚未解析 PK 的关系） ---- */
    let deferredRels: Relation[] = [];
    function warnSelfNotNull(relName:string, tableName:string) {
      warnings.push(tr(
        '自引用关系「' + relName + '」在 ' + tableName + ' 上生成 NOT NULL 自引用外键（ON DELETE RESTRICT），插入首行需要延迟约束（DEFERRABLE）或先设为可空。',
        'Self-referential relationship "' + relName + '" creates a NOT NULL self-FK on ' + tableName + ' (ON DELETE RESTRICT); bootstrapping the first row requires a DEFERRABLE constraint or nullable column.',
        'La relazione autoriferita "' + relName + '" genera una FK NOT NULL su ' + tableName + ' (ON DELETE RESTRICT); l’inserimento iniziale richiede un vincolo DEFERRABLE o una colonna nullable.'
      ));
    }
    function warnTotalNonFkSide(kind:'1:N'|'1:1', relName:string, nonFkEntName:string, nonFkMin:number, holderTableName:string) {
      if (kind === '1:N') {
        warnings.push(tr(
          '1:N 关系「' + relName + '」中多端「' + nonFkEntName + '」为完全参与 (min=' + nonFkMin + ')，仅靠 ' + holderTableName + ' 上的 SQL 外键无法强制保证（需触发器或应用校验）。',
          '1:N relationship "' + relName + '": total participation (min=' + nonFkMin + ') on the many-side "' + nonFkEntName + '" cannot be enforced by SQL FKs alone (use a trigger or application check).',
          'Relazione 1:N "' + relName + '": la partecipazione totale (min=' + nonFkMin + ') sul lato N "' + nonFkEntName + '" non può essere garantita dalle sole FK SQL (usa un trigger o controllo applicativo).'
        ));
      } else {
        warnings.push(tr(
          '1:1 关系「' + relName + '」中「' + nonFkEntName + '」侧为完全参与 (min=' + nonFkMin + ')，但外键位于 ' + holderTableName + '，仅靠 SQL 外键无法强制保证（需触发器或应用校验）。',
          '1:1 relationship "' + relName + '": total participation (min=' + nonFkMin + ') on "' + nonFkEntName + '" cannot be enforced by SQL FKs alone since the FK resides on ' + holderTableName + ' (use a trigger or application check).',
          'Relazione 1:1 "' + relName + '": la partecipazione totale (min=' + nonFkMin + ') di "' + nonFkEntName + '" non può essere garantita dalla sola FK su ' + holderTableName + ' (usa un trigger o controllo applicativo).'
        ));
      }
    }

    function processRelationship(rel:Relation, deferPending:boolean) {
      if (mergedRels.has(rel.id)) return;
      if (identifyingRels[rel.id]) {
        const weakPart = rel.participants.map(function (p) { return getEntity(p.entityId); })
          .find(function (e) { return e && e.weak; });
        const target = weakPart ? tableByEntity[weakPart.id] : null;
        if (weakPart && target && rel.attributes.length) {
          addRelAttributes(target, rel, true);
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
            if (deferPending && hasPendingPk(otherSide.ent.id)) { deferredRels.push(rel); return; }
            // 1:N with parent on 1-side -> push FK onto each concrete child table cleanly!
            const otherPk = pkColumnsOf(otherSide.table);
            if (!otherPk.length) { warnings.push('关系「' + rel.name + '」无法生成外键（' + otherSide.table.name + ' 没有主键）。'); return; }
            const nn = pushedSide.p.min >= 1;
            concreteSides.forEach(cs => {
              const grp = 'rel:' + rel.id + ':' + otherSide.p.id + ':' + otherSide.table.name;
              const prefix = (otherSide.p.role && otherSide.p.role.trim()) ? ident(otherSide.p.role) : util.lowerFirst(otherSide.table.name);
              const isSelf = cs.table.name === otherSide.table.name;
              const { onDelete, onUpdate } = resolveFkActions(rel, nn ? (isSelf ? 'RESTRICT' : 'CASCADE') : 'SET NULL', 'CASCADE', nn);
              otherPk.forEach(pc => {
                addColumn(cs.table, {
                  name: prefix + '_' + pc.name, type: pc.type, sources: pc.sources,
                  nn, fk: { table: otherSide.table.name, column: pc.name, group: grp, onDelete, onUpdate }, note: '1:N ' + rel.name
                }, rel.id);
              });
              if (isSelf && nn) warnSelfNotNull(rel.name, cs.table.name);
              addRelAttributes(cs.table, rel, nn, true);
              dedupe(cs.table);
            });
            if (otherSide.p.min >= 1) warnTotalNonFkSide('1:N', rel.name, otherSide.ent.name, otherSide.p.min, childTableNames);
            notes.push(tr(
              'ISA 下沉重定向：1:N 关系「' + rel.name + '」的外键下沉到各具体子表（' + childTableNames + '），引用 ' + otherSide.table.name + '。',
              'ISA concrete-subtypes redirect: 1:N relationship "' + rel.name + '" FK pushed to concrete child tables (' + childTableNames + ') referencing ' + otherSide.table.name + '.',
              'Reindirizzamento ISA sottotipi concreti: chiave esterna della relazione 1:N "' + rel.name + '" aggiunta alle sottotabelle (' + childTableNames + ') verso ' + otherSide.table.name + '.'
            ));
            return;
          }
          if (pushedSide.p.max === '1' && otherSide.p.max === '1') {
            if (deferPending && hasPendingPk(otherSide.ent.id)) { deferredRels.push(rel); return; }
            // 1:1 -> place unique FK on each concrete child table referencing the concrete other table
            const otherPk = pkColumnsOf(otherSide.table);
            if (!otherPk.length) { warnings.push('关系「' + rel.name + '」无法生成外键（' + otherSide.table.name + ' 没有主键）。'); return; }
            const nn = pushedSide.p.min >= 1;
            concreteSides.forEach(cs => {
              const singleUq = otherPk.length === 1;
              const uqGroup: Column[] = [];
              const grp = 'rel:' + rel.id + ':' + otherSide.p.id + ':' + otherSide.table.name;
              const prefix = (otherSide.p.role && otherSide.p.role.trim()) ? ident(otherSide.p.role) : util.lowerFirst(otherSide.table.name);
              const isSelf = cs.table.name === otherSide.table.name;
              const { onDelete, onUpdate } = resolveFkActions(rel, nn ? (isSelf ? 'RESTRICT' : 'CASCADE') : 'SET NULL', 'CASCADE', nn);
              otherPk.forEach(pc => {
                const rec = addColumn(cs.table, {
                  name: prefix + '_' + pc.name, type: pc.type, sources: pc.sources,
                  nn, uniq: singleUq,
                  fk: { table: otherSide.table.name, column: pc.name, group: grp, onDelete, onUpdate }, note: '1:1 ' + rel.name
                }, rel.id);
                if (!singleUq) uqGroup.push(rec);
              });
              if (!singleUq && uqGroup.length > 1) cs.table.uniqueGroups.push(uqGroup);
              if (isSelf && nn) warnSelfNotNull(rel.name, cs.table.name);
              addRelAttributes(cs.table, rel, nn, true);
              dedupe(cs.table);
            });
            if (otherSide.p.min >= 1) warnTotalNonFkSide('1:1', rel.name, otherSide.ent.name, otherSide.p.min, childTableNames);
            notes.push(tr(
              'ISA 下沉重定向：1:1 关系「' + rel.name + '」的外键下沉到各具体子表（' + childTableNames + '），需额外检查跨子表唯一性。',
              'ISA concrete-subtypes redirect: 1:1 relationship "' + rel.name + '" unique FK pushed to concrete child tables (' + childTableNames + '); cross-table uniqueness needs extra check.',
              'Reindirizzamento ISA sottotipi concreti: chiave esterna univoca 1:1 "' + rel.name + '" copiata in (' + childTableNames + '); univocità globale da verificare.'
            ));
            return;
          }
          if (otherSide.p.max === '1' && pushedSide.p.max !== '1') {
            if (deferPending && concreteSides.some(cs => hasPendingPk(cs.ent.id))) { deferredRels.push(rel); return; }
            // 1:N with parent on N-side -> polymorphic FK: add one nullable FK per concrete child on otherSide.table
            const polyGroups: Column[][] = [];
            const { onDelete, onUpdate } = resolveFkActions(rel, 'SET NULL', 'CASCADE', false);
            concreteSides.forEach(cs => {
              const pk = pkColumnsOf(cs.table);
              if (!pk.length) return;
              const grp = 'rel:' + rel.id + ':' + cs.ent.id + ':' + cs.table.name;
              const groupCols: Column[] = [];
              pk.forEach(pc => {
                const rec = addColumn(otherSide.table, {
                  name: fkNameSimple(cs.table, pc), type: pc.type, sources: pc.sources,
                  nn: false, fk: { table: cs.table.name, column: pc.name, group: grp, onDelete, onUpdate }, note: '1:N ' + rel.name + ' (ISA)'
                }, rel.id);
                groupCols.push(rec);
              });
              if (groupCols.length) polyGroups.push(groupCols);
            });
            addRelAttributes(otherSide.table, rel, otherSide.p.min >= 1);
            dedupe(otherSide.table);
            if (polyGroups.length >= 2) {
              const parentConcreteIsa = (isasByParent.get(pushedSide.ent.id) || []).find(i => isaStrategyOf(i) === 'concrete-subtypes');
              const isOverlapping = parentConcreteIsa?.exclusivity === 'o';
              const terms = polyGroups.map(cols => {
                const cond = cols.map(c => c.name + ' IS NOT NULL').join(' AND ');
                return '(CASE WHEN ' + cond + ' THEN 1 ELSE 0 END)';
              });
              const sumExpr = '(' + terms.join(' + ') + ')';
              const op = isOverlapping ? (otherSide.p.min >= 1 ? '>= 1' : '') : (otherSide.p.min >= 1 ? '= 1' : '<= 1');
              if (op) addCheck(otherSide.table, sumExpr + ' ' + op);
            }
            if (pushedSide.p.min >= 1) warnTotalNonFkSide('1:N', rel.name, pushedSide.ent.name, pushedSide.p.min, otherSide.table.name);
            notes.push(tr(
              'ISA 下沉重定向：1:N 关系「' + rel.name + '」在 ' + otherSide.table.name + ' 中为每个具体子表（' + childTableNames + '）各生成可空外键，并添加互斥 CHECK 约束。',
              'ISA concrete-subtypes redirect: 1:N relationship "' + rel.name + '" adds nullable per-subtype FKs on ' + otherSide.table.name + ' referencing (' + childTableNames + ') with mutual-exclusion CHECK.',
              'Reindirizzamento ISA sottotipi concreti: la relazione 1:N "' + rel.name + '" aggiunge chiavi esterne nullable in ' + otherSide.table.name + ' verso (' + childTableNames + ') con CHECK di esclusività.'
            ));
            warnings.push(tr(
              '多态外键提示：' + otherSide.table.name + ' 引用已下沉父实体「' + pushedSide.ent.name + '」，拆分为多个可空外键（' + childTableNames + '）。',
              'Polymorphic FK notice: ' + otherSide.table.name + ' references pushed-down parent "' + pushedSide.ent.name + '", split into nullable FKs (' + childTableNames + ').',
              'Avviso FK polimorfica: ' + otherSide.table.name + ' riferisce il padre eliminato "' + pushedSide.ent.name + '", suddiviso in FK nullable (' + childTableNames + ').'
            ));
            return;
          }
        }
        if (deferPending && expandedLists.some(list => list.some(s => hasPendingPk(s.ent.id)))) {
          deferredRels.push(rel);
          return;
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
        const { onDelete: jtDel, onUpdate: jtUpd } = resolveFkActions(rel, 'CASCADE', 'CASCADE', true);
        combos.forEach(combo => {
          const suffix = combo.filter(s => pushedDownParent.has(s.origEnt.id)).map(s => s.ent.name).join('_');
          const jt: Table = { ...(linked ? { sources: sources(rel) } : {}), name: claimTableName(rel.name + (suffix ? '_' + suffix : '')), sourceLabel: 'ISA 展开关系 ' + rel.name, columns: [], uniqueGroups: [] };
          const seenTbl = new Map<string, number>();
          const oneSides = combo.length >= 3 ? combo.filter(s => s.p.max === '1') : [];
          const primaryOne = oneSides.length ? oneSides[0] : null;
          const comboCols = new Map<typeof combo[number], Column[]>();
          combo.forEach((side, idx) => {
            const pk = pkColumnsOf(side.table);
            if (!pk.length) return;
            const cnt = (seenTbl.get(side.table.name) || 0) + 1;
            seenTbl.set(side.table.name, cnt);
            const grp = 'rel:' + rel.id + ':' + side.p.id + ':' + idx + ':' + side.table.name;
            const inPk = primaryOne ? side === primaryOne : true;
            const addedCols: Column[] = [];
            pk.forEach(pc => {
              const colName = (side.p.role && side.p.role.trim())
                ? ident(side.p.role) + '_' + pc.name
                : (cnt > 1 ? util.lowerFirst(side.table.name) + '_' + cnt + '_' + pc.name : fkNameSimple(side.table, pc));
              addedCols.push(addColumn(jt, { name: colName, type: pc.type, sources: pc.sources, pk: inPk, nn: true, fk: { table: side.table.name, column: pc.name, group: grp, onDelete: jtDel, onUpdate: jtUpd } }, rel.id));
            });
            comboCols.set(side, addedCols);
          });
          if (oneSides.length > 1) {
            for (const alt of oneSides) {
              if (alt === primaryOne) continue;
              const altCols = comboCols.get(alt) || [];
              if (altCols.length === 1) altCols[0].uniq = true;
              else if (altCols.length > 1) jt.uniqueGroups.push(altCols);
            }
          }
          addRelAttributes(jt, rel, true, true, true);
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

      if (parts.length === 1) {
        const a = parts[0];
        if (deferPending && hasPendingPk(a.ent.id)) { deferredRels.push(rel); return; }
        if (foldedChildIds.has(a.ent.id)) {
          notes.push(tr(
            'ISA 单表重定向：关系「' + rel.name + '」原连接子实体「' + a.ent.name + '」，外键重定向至父表 ' + a.table.name + '（需配合区分列校验）。',
            'ISA single-table redirect: relationship "' + rel.name + '" on subtype "' + a.ent.name + '" redirects FK to parent table ' + a.table.name + ' (validate subtype via discriminator).',
            'Reindirizzamento ISA tabella unica: la relazione "' + rel.name + '" sul sottotipo "' + a.ent.name + '" punta alla tabella padre ' + a.table.name + ' (verifica discriminatore).'
          ));
        }
        if (a.p.max === '1') {
          const fks = pkColumnsOf(a.table);
          if (!fks.length) { warnings.push('关系「' + rel.name + '」无法生成外键（目标表没有主键）。'); return; }
          const prefix = (a.p.role && a.p.role.trim()) ? ident(a.p.role) : util.lowerFirst(a.table.name);
          const grp = 'rel:' + rel.id + ':' + a.p.id + ':' + a.table.name;
          const nn = !foldedChildIds.has(a.ent.id) && a.p.min >= 1;
          const { onDelete, onUpdate } = resolveFkActions(rel, nn ? 'RESTRICT' : 'SET NULL', 'CASCADE', nn);
          fks.forEach(function (pc) {
            addColumn(a.table, {
              name: prefix + '_' + pc.name, type: pc.type, sources:pc.sources,
              nn, fk: { table: a.table.name, column: pc.name, group: grp, onDelete, onUpdate }, note: '一元关系 ' + rel.name
            }, rel.id);
          });
          if (nn) warnSelfNotNull(rel.name, a.table.name);
          addRelAttributes(a.table, rel, nn);
          dedupe(a.table);
          notes.push('一元关系「' + rel.name + '」：在 ' + a.table.name + ' 中增加自引用外键。');
        } else {
          const jt:Table = {...(linked?{sources:sources(rel)}:{}), name: claimTableName(rel.name), sourceLabel: '一元关系 ' + rel.name, columns: [], uniqueGroups: [] };
          const fks = pkColumnsOf(a.table);
          if (!fks.length) { warnings.push('关系「' + rel.name + '」无法生成关联表（目标表没有主键）。'); return; }
          const prefix = util.lowerFirst(a.table.name);
          const grp1 = 'rel:' + rel.id + ':u1:' + a.table.name;
          const grp2 = 'rel:' + rel.id + ':u2:' + a.table.name;
          const { onDelete, onUpdate } = resolveFkActions(rel, 'CASCADE', 'CASCADE', true);
          fks.forEach(function (pc) {
            addColumn(jt, { name: prefix + '_1_' + pc.name, type: pc.type, sources:pc.sources, pk: true, nn: true, fk: { table: a.table.name, column: pc.name, group: grp1, onDelete, onUpdate } }, rel.id);
            addColumn(jt, { name: prefix + '_2_' + pc.name, type: pc.type, sources:pc.sources, pk: true, nn: true, fk: { table: a.table.name, column: pc.name, group: grp2, onDelete, onUpdate } }, rel.id);
          });
          addRelAttributes(jt, rel, true, false, true);
          dedupe(jt);
          tables.push(jt);
          notes.push('一元 N 关系「' + rel.name + '」：生成关联表 ' + jt.name + '。');
        }
        return;
      }

      if (parts.length === 2) {
        const A = parts[0], B = parts[1];
        const emitFoldNotes = () => {
          parts.forEach(side => {
            if (foldedChildIds.has(side.ent.id)) {
              notes.push(tr(
                'ISA 单表重定向：关系「' + rel.name + '」原连接子实体「' + side.ent.name + '」，外键重定向至父表 ' + side.table.name + '（需配合区分列校验）。',
                'ISA single-table redirect: relationship "' + rel.name + '" on subtype "' + side.ent.name + '" redirects FK to parent table ' + side.table.name + ' (validate subtype via discriminator).',
                'Reindirizzamento ISA tabella unica: la relazione "' + rel.name + '" sul sottotipo "' + side.ent.name + '" punta alla tabella padre ' + side.table.name + ' (verifica discriminatore).'
              ));
            }
          });
        };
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
          // 1:1：优先遵循用户指定的 mapping，否则外键放在完全参与（min=1）的一侧
          let holder = A, other = B;
          if (rel.mapping === 'fk-first') { holder = A; other = B; }
          else if (rel.mapping === 'fk-second') { holder = B; other = A; }
          else {
            if (A.p.min >= 1 && B.p.min < 1) { holder = A; other = B; }
            else if (B.p.min >= 1 && A.p.min < 1) { holder = B; other = A; }
          }
          if (deferPending && hasPendingPk(other.ent.id)) { deferredRels.push(rel); return; }
          emitFoldNotes();
          const otherPk = pkColumnsOf(other.table);
          if (!otherPk.length) { warnings.push('关系「' + rel.name + '」无法生成外键（' + other.table.name + ' 没有主键）。'); return; }
          const singleUq = otherPk.length === 1;
          const uqGroup:Column[] = [];
          const grp = 'rel:' + rel.id + ':' + other.p.id + ':' + other.table.name;
          const nn = !foldedChildIds.has(holder.ent.id) && holder.p.min >= 1;
          const isSelf = holder.table.name === other.table.name;
          const { onDelete, onUpdate } = resolveFkActions(rel, nn ? (isSelf ? 'RESTRICT' : 'CASCADE') : 'SET NULL', 'CASCADE', nn);
          otherPk.forEach(function (pc) {
            const colRec = addColumn(holder.table, {
              name: fkColName(holder, other, pc, ''), type: pc.type, sources:pc.sources, nn,
              uniq: singleUq, fk: { table: other.table.name, column: pc.name, group: grp, onDelete, onUpdate }, note: '1:1 ' + rel.name
            }, rel.id);
            if (!singleUq) uqGroup.push(colRec);
          });
          if (!singleUq && uqGroup.length > 1) {
            holder.table.uniqueGroups = holder.table.uniqueGroups || [];
            holder.table.uniqueGroups.push(uqGroup);
          }
          if (isSelf && nn) warnSelfNotNull(rel.name, holder.table.name);
          if (other.p.min >= 1) warnTotalNonFkSide('1:1', rel.name, other.ent.name, other.p.min, holder.table.name);
          addRelAttributes(holder.table, rel, nn);
          dedupe(holder.table);
          notes.push('1:1 关系「' + rel.name + '」：外键放在 ' + holder.table.name + ' 中并加唯一约束，引用 ' + other.table.name + '。');
          return;
        }
        if (A.p.max !== '1' && B.p.max !== '1') {
          if (deferPending && (hasPendingPk(A.ent.id) || hasPendingPk(B.ent.id))) { deferredRels.push(rel); return; }
          emitFoldNotes();
          const jt:Table = {...(linked?{sources:sources(rel)}:{}), name: claimTableName(rel.name), sourceLabel: 'N:M 关系 ' + rel.name, columns: [], uniqueGroups: [] };
          const isRecursive = A.ent.id === B.ent.id;
          const sameTable = A.table === B.table;
          const { onDelete, onUpdate } = resolveFkActions(rel, 'CASCADE', 'CASCADE', true);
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
                fk: { table: side.table.name, column: pc.name, group: grp, onDelete, onUpdate }
              }, rel.id);
            });
          });
          const relKeys = addRelAttributes(jt, rel, true, false, true);
          dedupe(jt);
          tables.push(jt);
          notes.push('N:M 关系「' + rel.name + '」：生成关联表 ' + jt.name + '，主键由两端外键' +
            (relKeys.length ? '与关系键（' + relKeys.map(c => c.name).join(', ') + '）' : '') + '组成' +
            (rel.attributes.length ? '，关系属性作为表的列' : '') + '。');
          return;
        }
        // 1:N：外键放在最大基数为 1 的一侧
        const one = A.p.max === '1' ? A : B;
        const many = one === A ? B : A;
        if (deferPending && hasPendingPk(many.ent.id)) { deferredRels.push(rel); return; }
        emitFoldNotes();
        const manyPk = pkColumnsOf(many.table);
        if (!manyPk.length) { warnings.push('关系「' + rel.name + '」无法生成外键（' + many.table.name + ' 没有主键）。'); return; }
        const grp = 'rel:' + rel.id + ':' + many.p.id + ':' + many.table.name;
        const oneFolded = foldedChildIds.has(one.ent.id);
        const nn = !oneFolded && one.p.min >= 1;
        const isSelf = one.table.name === many.table.name;
        const { onDelete, onUpdate } = resolveFkActions(rel, nn ? (isSelf ? 'RESTRICT' : 'CASCADE') : 'SET NULL', 'CASCADE', nn);
        manyPk.forEach(function (pc) {
          addColumn(one.table, {
            name: fkColName(one, many, pc, ''), type: pc.type, sources:pc.sources, nn,
            fk: { table: many.table.name, column: pc.name, group: grp, onDelete, onUpdate }, note: '1:N ' + rel.name
          }, rel.id);
        });
        if (isSelf && nn) warnSelfNotNull(rel.name, one.table.name);
        if (many.p.min >= 1) warnTotalNonFkSide('1:N', rel.name, many.ent.name, many.p.min, one.table.name);
        addRelAttributes(one.table, rel, nn);
        dedupe(one.table);
        notes.push('1:N 关系「' + rel.name + '」：外键放在「' + one.ent.name + '」（最大基数为 1 的一侧），引用「' + many.ent.name + '」的主键' +
          (oneFolded ? '（单表子实体，外键必须可空）' : (nn ? '，且为 NOT NULL / ON DELETE ' + onDelete : '，允许为空 / ON DELETE ' + onDelete)) + '。');
        return;
      }

      if (deferPending && parts.some(side => hasPendingPk(side.ent.id))) { deferredRels.push(rel); return; }
      parts.forEach(side => {
        if (foldedChildIds.has(side.ent.id)) {
          notes.push(tr(
            'ISA 单表重定向：关系「' + rel.name + '」原连接子实体「' + side.ent.name + '」，外键重定向至父表 ' + side.table.name + '（需配合区分列校验）。',
            'ISA single-table redirect: relationship "' + rel.name + '" on subtype "' + side.ent.name + '" redirects FK to parent table ' + side.table.name + ' (validate subtype via discriminator).',
            'Reindirizzamento ISA tabella unica: la relazione "' + rel.name + '" sul sottotipo "' + side.ent.name + '" punta alla tabella padre ' + side.table.name + ' (verifica discriminatore).'
          ));
        }
      });
      // n 元关系（在参与度 (min,max) 记法下，max='1' 表示该实体至多参与一次，即 E -> 其余参与实体，该端单独构成最小主键）
      const jt:Table = {...(linked?{sources:sources(rel)}:{}), name: claimTableName(rel.name), sourceLabel: rel.participants.length + ' 元关系 ' + rel.name, columns: [], uniqueGroups: [] };
      const entCounts:Record<string,number> = Object.create(null);
      parts.forEach(function (side) { entCounts[side.ent.id] = (entCounts[side.ent.id] || 0) + 1; });
      const entSeen:Record<string,number> = Object.create(null);
      const oneSides = parts.filter(side => side.p.max === '1');
      const primaryOne = oneSides.length ? oneSides[0] : null;
      const sideCols = new Map<Side, Column[]>();
      const { onDelete: nDel, onUpdate: nUpd } = resolveFkActions(rel, 'CASCADE', 'CASCADE', true);
      parts.forEach(function (side) {
        const pk = pkColumnsOf(side.table);
        if (!pk.length) { warnings.push('关系「' + rel.name + '」无法生成关联表（' + side.table.name + ' 没有主键）。'); return; }
        entSeen[side.ent.id] = (entSeen[side.ent.id] || 0) + 1;
        const dup = entCounts[side.ent.id] > 1;
        const grp = 'rel:' + rel.id + ':' + side.p.id + ':' + side.table.name;
        const inPk = primaryOne ? side === primaryOne : true;
        const added: Column[] = [];
        pk.forEach(function (pc) {
          let colName;
          if (side.p.role && side.p.role.trim()) colName = ident(side.p.role) + '_' + pc.name;
          else if (dup) colName = util.lowerFirst(side.table.name) + '_' + entSeen[side.ent.id] + '_' + pc.name;
          else colName = util.lowerFirst(side.table.name) + '_' + pc.name;
          const rec = addColumn(jt, {
            name: colName, type: pc.type, sources:pc.sources, pk: inPk,
            nn: true, fk: { table: side.table.name, column: pc.name, group: grp, onDelete: nDel, onUpdate: nUpd }
          }, rel.id);
          added.push(rec);
        });
        sideCols.set(side, added);
      });
      const relKeys = addRelAttributes(jt, rel, !primaryOne, false, true);
      if (oneSides.length > 1) {
        for (const alt of oneSides) {
          if (alt === primaryOne) continue;
          const ckCols: Column[] = [...(sideCols.get(alt) || [])];
          if (ckCols.length === 1) ckCols[0].uniq = true;
          else if (ckCols.length > 1) jt.uniqueGroups.push(ckCols);
        }
      }
      dedupe(jt);
      tables.push(jt);
      if (primaryOne) {
        const otherNames = parts.filter(s => s !== primaryOne).map(s => s.p.role?.trim() ? s.ent.name + '(' + s.p.role.trim() + ')' : s.ent.name).join(', ');
        notes.push(tr(
          rel.participants.length + ' 元关系「' + rel.name + '」：参与端 ' + primaryOne.ent.name + ' (max=1) 决定 (' + otherNames + ')，关联表 ' + jt.name + ' 以 ' + primaryOne.ent.name + ' 作为最小主键。',
          rel.participants.length + '-ary relationship "' + rel.name + '": participant ' + primaryOne.ent.name + ' (max=1) determines (' + otherNames + '); minimal PK on ' + jt.name + ' is ' + primaryOne.ent.name + '.',
          'Relazione ' + rel.participants.length + '-aria "' + rel.name + '": il partecipante ' + primaryOne.ent.name + ' (max=1) determina (' + otherNames + '); chiave primaria minima su ' + jt.name + ': ' + primaryOne.ent.name + '.'
        ));
      } else {
        notes.push(rel.participants.length + ' 元关系「' + rel.name + '」：生成关联表 ' + jt.name + '，包含全部参与实体的外键' +
          (relKeys.length ? '及关系键（' + relKeys.map(c => c.name).join(', ') + '）' : '') + '。');
      }
    }

    model.relationships.forEach(rel => processRelationship(rel, true));

    /* ---- 3b. 外键充当主键 + 弱实体/ISA 延迟主键传播（迭代固定点） ---- */
    (function resolvePendingPks() {
      const fkPkEntities = entities.filter(e => tableByEntity[e.id]?._fkPk);
      const maxRounds = entities.length + model.relationships.length + 10;
      for (let round = 0; round < maxRounds; round += 1) {
        let progressed = false;

        fkPkEntities.forEach(function (ent) {
          const table = tableByEntity[ent.id];
          if (!table || !table._fkPk) return;
          const wanted: { table: Table, pc: Column, relId: string }[] = [];
          const seenWanted = new Set<string>();
          let unresolved = false;
          table._fkPk.forEach(function (x) {
            if ((hasPendingPk(x.targetEntityId) && x.targetEntityId !== ent.id) || (x.relId && deferredRels.some(r => r.id === x.relId))) {
              unresolved = true;
              return;
            }
            const tt = tableByEntity[x.targetEntityId];
            const pcs = tt ? pkColumnsOf(tt) : [];
            if (!pcs.length) unresolved = true;
            pcs.forEach(function (pc) {
              const key = x.relId + '|' + tt.name + '|' + pc.name;
              if (seenWanted.has(key)) return;
              seenWanted.add(key);
              wanted.push({ table: tt, pc: pc, relId: x.relId });
            });
          });
          if (unresolved) return;
          if (!wanted.length) {
            delete table._fkPk;
            return;
          }
          wanted.forEach(function (w) {
            let hit = false;
            table.columns.forEach(function (c) {
              if (!c.fk || c.fk.table !== w.table.name || c.fk.column !== w.pc.name) return;
              const cRelId = fkRelMap.get(c);
              const matchesRel = w.relId
                ? (cRelId === w.relId || c.fk.group.startsWith('rel:' + w.relId + ':') || c.fk.group.startsWith('weak:' + w.relId + ':'))
                : !hit;
              if (matchesRel) {
                c.pk = true;
                c.nn = true;
                if (c.fk.onDelete === 'SET NULL') {
                  c.fk.onDelete = c.fk.table === table.name ? 'RESTRICT' : 'CASCADE';
                }
                if (!c.fk.onUpdate) c.fk.onUpdate = 'CASCADE';
                hit = true;
              }
            });
            if (!hit) {
              addColumn(table, {
                name: util.lowerFirst(w.table.name) + '_' + w.pc.name, type: w.pc.type,
                pk: true, nn: true,
                fk: {
                  table: w.table.name, column: w.pc.name,
                  group: 'fkpk:' + (w.relId ? w.relId + ':' : '') + w.table.name,
                  onDelete: w.table.name === table.name ? 'RESTRICT' : 'CASCADE',
                  onUpdate: 'CASCADE'
                },
                note: '外键主键'
              }, w.relId);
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

        for (const [entId, item] of Array.from(pendingWeak.entries())) {
          if (item.owners.some(x => hasPendingPk(x.ownerTableId))) continue;
          item.owners.forEach(({ ow, ownerTableId }) => {
            const ot = tableByEntity[ownerTableId];
            const fks = ot ? pkColumnsOf(ot) : [];
            if (!fks.length) {
              warnings.push('所有者实体「' + ow.owner.name + '」没有主键，弱实体「' + item.ent.name + '」无法继承主键。');
            } else {
              const prefix = (ow.ownerPart.role && ow.ownerPart.role.trim()) ? ident(ow.ownerPart.role) : util.lowerFirst(ot.name);
              const { onDelete, onUpdate } = resolveFkActions(ow.rel, 'CASCADE', 'CASCADE', true);
              const grp = 'weak:' + ow.rel.id + ':' + ow.ownerPart.id + ':' + ot.name;
              fks.forEach(function (pc) {
                addColumn(item.table, {
                  name: prefix + '_' + pc.name, type: pc.type, sources: pc.sources, pk: true, nn: true,
                  fk: { table: ot.name, column: pc.name, group: grp, onDelete, onUpdate }, note: '标识关系'
                }, ow.rel.id);
              });
            }
          });
          const ownerNames = item.owners.map(x => x.ow.owner.name).join('、');
          notes.push('弱实体「' + item.ent.name + '」：主键 = 所有者「' + ownerNames + '」主键 + 部分键（' +
            (item.partials.length ? item.partials.join(', ') : '无') + '）。');
          dedupe(item.table);
          pendingWeak.delete(entId);
          progressed = true;
        }

        for (const [entId, item] of Array.from(pendingIsa.entries())) {
          if (hasPendingPk(item.parent.id)) continue;
          const pt = tableByEntity[item.parent.id];
          const fks = pt ? pkColumnsOf(pt) : [];
          fks.forEach(function (pc) {
            addColumn(item.table, {
              name: pc.name, type: pc.type, sources: pc.sources, pk: true, nn: true,
              fk: { table: pt.name, column: pc.name, group: 'isa:' + item.parent.id + ':' + pt.name, onDelete: 'CASCADE', onUpdate: 'CASCADE' }, note: '继承自 ' + item.parent.name
            });
          });
          if (fks.length) emitIsaParentChildNotes(item.ent, item.parent);
          dedupe(item.table);
          pendingIsa.delete(entId);
          progressed = true;
        }

        if (deferredRels.length) {
          const prevCount = deferredRels.length;
          const batch = deferredRels;
          deferredRels = [];
          batch.forEach(rel => processRelationship(rel, true));
          if (deferredRels.length < prevCount) progressed = true;
        }

        if (!progressed) break;
      }

      fkPkEntities.forEach(function (ent) {
        const table = tableByEntity[ent.id];
        if (!table || !table._fkPk) return;
        if (!pkColumnsOf(table).length) {
          addColumn(table, { name: 'id', type: 'INT', pk: true, nn: true });
          warnings.push('实体「' + ent.name + '」的外键主键目标不存在或没有主键，已生成代理主键 id。');
          dedupe(table);
        }
        delete table._fkPk;
      });
      for (const [entId, item] of Array.from(pendingWeak.entries())) {
        const ownerNames = item.owners.map(x => x.ow.owner.name).join('、');
        warnings.push('所有者实体「' + ownerNames + '」没有主键，弱实体「' + item.ent.name + '」无法继承主键。');
        if (!pkColumnsOf(item.table).length) {
          addColumn(item.table, { name: 'id', type: 'INT', pk: true, nn: true });
          dedupe(item.table);
        }
        pendingWeak.delete(entId);
      }
      for (const [entId, item] of Array.from(pendingIsa.entries())) {
        if (!pkColumnsOf(item.table).length) {
          addColumn(item.table, { name: 'id', type: 'INT', pk: true, nn: true });
          warnings.push('ISA 子实体「' + item.ent.name + '」无法继承父实体「' + item.parent.name + '」主键，已生成代理主键 id。');
          dedupe(item.table);
        }
        pendingIsa.delete(entId);
      }
      if (deferredRels.length) {
        const rest = deferredRels;
        deferredRels = [];
        rest.forEach(rel => processRelationship(rel, false));
      }
    })();

    /* ---- 3c. 多值属性（含嵌套复合子属性与关系多值属性） -> 独立规范化子表 ---- */
    function emitMultivaluedTable(
      ownerTable: Table,
      tableBaseName: string,
      attr: Field,
      displayOwner: string,
      displayPath: string,
      pushed: boolean,
      entityId?: string,
      isRel = false
    ) {
      const minReq = attr.min ? ' (min=' + attr.min + ')' : '';
      const hasKids = !!(attr.children && attr.children.length);
      const mt: Table = {
        ...(linked ? { sources: sources(attr) } : {}),
        name: claimTableName(tableBaseName),
        sourceLabel: isRel ? (hasKids ? '关系多值复合属性' : '关系多值属性') : (hasKids ? '多值复合属性' : '多值属性'),
        columns: [],
        uniqueGroups: [],
        ...(entityId ? { entityId } : {})
      };
      const fks = ownerTable ? pkColumnsOf(ownerTable) : [];
      if (ownerTable && fks.length) {
        fks.forEach(function (pc) {
          addColumn(mt, {
            name: util.lowerFirst(ownerTable.name) + '_' + pc.name,
            type: pc.type,
            sources: pc.sources,
            pk: true,
            nn: true,
            fk: {
              table: ownerTable.name,
              column: pc.name,
              group: 'mv:' + attr.id + ':' + ownerTable.name,
              onDelete: 'CASCADE',
              onUpdate: 'CASCADE'
            }
          });
        });
      }
      const nestedMulti: { field: Field, pathName: string, dotPath: string }[] = [];
      if (hasKids) {
        const flatLeaves: { field: Field, colName: string, req: boolean }[] = [];
        function collectMvLeaves(node: Field, prefix: string, dotPrefix: string, parentReq: boolean) {
          for (const ch of node.children || []) {
            if (virtual(ch)) continue;
            const nextName = prefix ? prefix + '_' + ch.name : ch.name;
            const nextDot = dotPrefix + '.' + ch.name;
            if (ch.multi) {
              nestedMulti.push({ field: ch, pathName: nextName, dotPath: nextDot });
              continue;
            }
            const req = parentReq && isAttrRequired(ch);
            if (ch.children?.length) collectMvLeaves(ch, nextName, nextDot, req);
            else if (!ch.composite) flatLeaves.push({ field: ch, colName: nextName, req });
          }
        }
        collectMvLeaves(attr, '', displayPath, true);
        const hasRequiredLeaf = flatLeaves.some(l => l.req);
        flatLeaves.forEach(function (leaf, idx) {
          const inPk = hasRequiredLeaf ? leaf.req : idx === 0;
          addColumn(mt, {
            name: leaf.colName,
            sources: sources(leaf.field),
            type: inferType(leaf.field.name, leaf.field.type),
            pk: inPk,
            nn: inPk || leaf.req,
            note: (inPk || leaf.req) ? '' : '可选 (0,1)'
          });
        });
        if (!flatLeaves.length) {
          addColumn(mt, { name: 'value', sources: sources(attr), type: inferType(attr.name, attr.type), pk: true, nn: true });
        }
      } else {
        addColumn(mt, { name: 'value', sources: sources(attr), type: inferType(attr.name, attr.type), pk: true, nn: true });
      }
      dedupe(mt);
      tables.push(mt);
      if (isRel) {
        notes.push(tr(
          (pushed ? 'ISA 下沉：' : '') + '关系「' + displayOwner + '」的多值属性「' + displayPath + '」规范化为独立子表 ' + mt.name + '（外键引用 ' + ownerTable.name + '）' + minReq + '。',
          (pushed ? 'ISA concrete-subtypes: ' : '') + 'Relationship "' + displayOwner + '" multivalued attribute "' + displayPath + '" normalized into child table ' + mt.name + ' referencing ' + ownerTable.name + minReq + '.',
          (pushed ? 'ISA sottotipi concreti: ' : '') + 'attributo multivalore "' + displayPath + '" della relazione "' + displayOwner + '" normalizzato nella tabella ' + mt.name + ' verso ' + ownerTable.name + minReq + '.'
        ));
      } else if (hasKids) {
        notes.push((pushed ? 'ISA 下沉：' : '') + '多值复合属性「' + displayOwner + '.' + displayPath + '」生成独立表 ' + mt.name + minReq + '。');
      } else {
        notes.push((pushed ? 'ISA 下沉：' : '') + '多值属性「' + displayOwner + '.' + displayPath + '」生成独立表 ' + mt.name + '（主键 = 实体主键 + value）' + minReq + '。');
      }
      nestedMulti.forEach(sub => {
        emitMultivaluedTable(mt, mt.name + '_' + sub.pathName, sub.field, displayOwner, sub.dotPath, pushed, entityId, isRel);
      });
    }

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
      if (!targetTables.length) return;
      function scanEntityMultivalued(list: Field[], pathPrefix: string, dotPrefix: string) {
        list.forEach(function (a) {
          if (virtual(a)) return;
          const nextPath = pathPrefix ? pathPrefix + '_' + a.name : a.name;
          const nextDot = dotPrefix ? dotPrefix + '.' + a.name : a.name;
          if (a.multi) {
            targetTables.forEach(({ ownerName, table: et, pushed }) => {
              emitMultivaluedTable(et, ownerName + '_' + nextPath, a, ent.name, nextDot, pushed, ent.id, false);
            });
            return;
          }
          if (a.children?.length) {
            scanEntityMultivalued(a.children, nextPath, nextDot);
          }
        });
      }
      scanEntityMultivalued(ent.attributes, '', '');
    });

    pendingRelMultivalued.forEach(item => {
      const baseName = !item.ownerTable.entityId
        ? item.ownerTable.name + '_' + item.pathName
        : item.pushed
          ? item.ownerTable.name + '_' + (item.rel.name || 'rel') + '_' + item.pathName
          : (item.rel.name || item.ownerTable.name) + '_' + item.pathName;
      emitMultivaluedTable(item.ownerTable, baseName, item.attr, item.rel.name, item.dotPath, item.pushed, undefined, true);
    });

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
  return analyzeMapping(model,isa,strategy,t,util)
}

export function checkModel(model:Model,translate?:Translate){return analyze(model).checks(model,translate)}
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
