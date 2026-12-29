import {cookieLanguage,syncLanguageCookie} from './language-cookie'
type TextMap=Record<string,string>
type Locale={texts:TextMap,attrs:TextMap}
type Pattern=[RegExp,(match:RegExpExecArray,locale:string)=>string]
declare const window:Window & typeof globalThis & {
  DDB_I18N_DICT?:Record<string,Locale>
  DDB_BOOT?:{LANG_KEY:string}
}
const DICT:Record<string,Locale> = window.DDB_I18N_DICT || { zh: { texts: {}, attrs: {} }, en: { texts: {}, attrs: {} }, it: { texts: {}, attrs: {} } };
var LANG_KEY = (window.DDB_BOOT && window.DDB_BOOT.LANG_KEY) || 'designerdb:v1:lang';
var ATTRS = ['title', 'placeholder', 'aria-label', 'alt'];
// 这些区域是用户数据 / 代码 / 正在内联编辑的地方，不翻译
var SKIP_SEL = [
  '[data-i18n-skip]',
  'pre', 'code', 'kbd', 'samp', 'script', 'style', 'textarea',
  '[contenteditable="true"]',
  '[data-edit-name]', '.er-attr-name', '.er-entity-name', '.er-rel-title',
  '.noer-field .fn', '.outline-list .oi-name:not([data-i18n])', '.si-name', '.ra-cols', '.ra-info .ln'
].join(',');

var lang = 'en';
const origText = new WeakMap<Node,string>();
const lastText = new WeakMap<Node,string>();
const origAttr = new WeakMap<Element,TextMap>();
const lastAttr = new WeakMap<Element,TextMap>();
const fragCache:Record<string,{map:TextMap,byChar:Record<string,string[]>}>=Object.create(null);
var scheduled = false;
var applying = false;

function readLang() {
  try {
    var v = localStorage.getItem(LANG_KEY);
    if (v === 'zh' || v === 'en' || v === 'it') return v;
  } catch (e) { }
  return cookieLanguage()||'en';
}
function saveLang(l:string) {
  syncLanguageCookie(l)
  try { localStorage.setItem(LANG_KEY, l); } catch (e) { }
}
function dictFor(l:string):Locale { return DICT[l] || {texts:{},attrs:{}}; }
function mapOf(kind:string) {
  var d = dictFor(lang);
  return (kind === 'attrs' ? d.attrs : d.texts) || {};
}
function lookup(map:TextMap, raw:string):string|null {
  if (!raw) return null;
  if (Object.prototype.hasOwnProperty.call(map, raw)) return map[raw];
  var t = raw.trim();
  if (!t) return null;
  if (Object.prototype.hasOwnProperty.call(map, t)) return map[t];
  return null;
}
function skip(node:Node) {
  var el = node instanceof Element ? node : node.parentElement;
  return !!(el && el.closest && el.closest(SKIP_SEL));
}

/* 片段替换：处理「2 属性」「1 项提示」这类运行时拼出来的文本 */
function fragIndex(l:string) {
  if (fragCache[l]) return fragCache[l];
  var map = dictFor(l).texts || {};
  var keys = Object.keys(map).filter(function (k) { return k.length >= 1; });
  keys.sort(function (a, b) { return b.length - a.length; });
  const byChar:Record<string,string[]>=Object.create(null);
  for (var i = 0; i < keys.length; i++) {
    var c = keys[i].charAt(0);
    if (!byChar[c]) byChar[c] = [];
    byChar[c].push(keys[i]);
  }
  fragCache[l] = { map: map, byChar: byChar };
  return fragCache[l];
}
function fragReplace(base:string) {
  var idx = fragIndex(lang);
  var out = '';
  var i = 0;
  while (i < base.length) {
    var cands = idx.byChar[base.charAt(i)];
    var matched = null;
    if (cands) {
      for (var j = 0; j < cands.length; j++) {
        var k = cands[j];
        if (base.substr(i, k.length) === k) { matched = k; break; }
      }
    }
    if (matched) { out += idx.map[matched]; i += matched.length; }
    else { out += base.charAt(i); i++; }
  }
  return out;
}

/* 运行时拼接句子的句式模板 */
const PATTERNS:Pattern[] = [
  [/^(\d+) \u4e2a\u5b9e\u4f53 \u00b7 (\d+) \u4e2a\u5173\u7cfb$/, function (m, l) { return l === 'it' ? m[1] + ' entit\u00e0 \u00b7 ' + m[2] + ' relazioni' : m[1] + ' entities \u00b7 ' + m[2] + ' relationships'; }],
  [/^(\d+) \u4e2a\u5b9e\u4f53$/, function (m, l) { return l === 'it' ? m[1] + ' entit\u00e0' : m[1] + ' entities'; }],
  [/^(\d+) \u4e2a\u5173\u7cfb$/, function (m, l) { return l === 'it' ? m[1] + ' relazioni' : m[1] + ' relationships'; }],
  [/^(\d+)\u7aef$/, function (m, l) { return l === 'it' ? m[1] + ' estremi' : m[1] + ' sides'; }],
  [/^(\d+) \u5b50$/, function (m, l) { return l === 'it' ? m[1] + ' figlie' : m[1] + ' children'; }],
  [/^(\d+) \u4e2a\u5b57\u6bb5 \u00b7 (\d+) \u4e2a\u5d4c\u5957$/, function (m, l) { return l === 'it' ? m[1] + ' campi \u00b7 ' + m[2] + ' annidati' : m[1] + ' fields \u00b7 ' + m[2] + ' nested'; }],
  [/^(\d+) \u4e2a\u5b57\u6bb5$/, function (m, l) { return l === 'it' ? m[1] + ' campi' : m[1] + ' fields'; }],
  [/^(\d+) \u4e2a\u96c6\u5408$/, function (m, l) { return l === 'it' ? m[1] + ' collezioni' : m[1] + ' collections'; }],
  [/^(\d+) \u4e2a\u5c5e\u6027$/, function (m, l) { return l === 'it' ? m[1] + ' attributi' : m[1] + ' attributes'; }],
  [/^\u5b9e\u4f53\u300c(.+?)\u300d\u6ca1\u6709\u53c2\u4e0e\u4efb\u4f55\u5173\u7cfb\uff0c\u5c06\u6210\u4e3a\u72ec\u7acb\u7684\u4e00\u5f20\u8868\u3002$/, function (m, l) {
    return l === 'it' ? 'L\u2019entit\u00e0 \u00ab' + m[1] + '\u00bb non partecipa a relazioni: diventa una tabella a s\u00e9.' : 'Entity \u201c' + m[1] + '\u201d takes part in no relationship, so it becomes a standalone table.';
  }],
  [/^\u5173\u7cfb\u300c(.+?)\u300d\u662f N:M \u4e14\u6709\u5c5e\u6027\uff0c\u5c5e\u6027\u4f1a\u653e\u5165\u65b0\u5efa\u7684\u5173\u8054\u8868\u3002$/, function (m, l) {
    return l === 'it' ? 'La relazione \u00ab' + m[1] + '\u00bb \u00e8 N:M con attributi: finiscono nella nuova tabella di associazione.' : 'Relationship \u201c' + m[1] + '\u201d is N:M with attributes; they go into the new junction table.';
  }],
  [/^N:M \u5173\u7cfb (.+)$/, function (m, l) { return l === 'it' ? 'Relazione N:M ' + m[1] : 'N:M relationship ' + m[1]; }],
  [/^ISA\uff1a\u5b50(?:\u5b9e\u4f53|\u7c7b)\u300c(.+?)\u300d\u7ee7\u627f\u7236(?:\u5b9e\u4f53|\u7c7b)\u300c(.+?)\u300d\u7684\u4e3b\u952e\u4f5c\u4e3a\u81ea\u8eab\u4e3b\u952e\uff08\u4e00\u8868\u4e00\u7c7b\u7684\u6620\u5c04\uff09\u3002$/, function (m, l) {
    return l === 'it' ? 'ISA: l’entità figlia \u00ab' + m[1] + '\u00bb eredita la chiave di \u00ab' + m[2] + '\u00bb (una tabella per classe).' : 'ISA: child entity \u201c' + m[1] + '\u201d inherits the primary key of \u201c' + m[2] + '\u201d (one table per class).';
  }],
  [/^ISA \u5b50(?:\u5b9e\u4f53|\u7c7b)\u300c(.+?)\u300d\u7684\u539f\u4e3b\u952e\u300c(.+?)\u300d\u6539\u4e3a\u552f\u4e00\u7ea6\u675f\u3002$/, function (m, l) {
    return l === 'it' ? 'ISA, entità figlia \u00ab' + m[1] + '\u00bb: la chiave \u00ab' + m[2] + '\u00bb diventa un vincolo di unicit\u00e0.' : 'ISA child entity \u201c' + m[1] + '\u201d: the original primary key \u201c' + m[2] + '\u201d becomes a unique constraint.';
  }],
  [/^1:N \u5173\u7cfb\u300c(.+?)\u300d\uff1a\u5916\u952e\u653e\u5728\u300c(.+?)\u300d\uff08\u6700\u5927\u57fa\u6570\u4e3a 1 \u7684\u4e00\u4fa7\uff09\uff0c\u5f15\u7528\u300c(.+?)\u300d\u7684\u4e3b\u952e(.*)$/, function (m, l) {
    var tail = m[4] || '';
    var cascade = /CASCADE/.test(tail);
    if (l === 'it') return 'Relazione 1:N \u00ab' + m[1] + '\u00bb: chiave in \u00ab' + m[2] + '\u00bb (lato con cardinalit\u00e0 massima 1) che referenzia la chiave di \u00ab' + m[3] + '\u00bb' + (cascade ? ', NOT NULL / ON DELETE CASCADE' : ', nullable / ON DELETE SET NULL') + '.';
    return '1:N relationship \u201c' + m[1] + '\u201d: foreign key in \u201c' + m[2] + '\u201d (the side with maximum cardinality 1) referencing the primary key of \u201c' + m[3] + '\u201d' + (cascade ? ', NOT NULL / ON DELETE CASCADE' : ', nullable / ON DELETE SET NULL') + '.';
  }],
  [/^N:M \u5173\u7cfb\u300c(.+?)\u300d\uff1a\u751f\u6210\u5173\u8054\u8868 (.+?)\uff0c\u4e3b\u952e\u7531\u4e24\u7aef\u5916\u952e\u7ec4\u6210(\uff0c\u5173\u7cfb\u5c5e\u6027\u4f5c\u4e3a\u8868\u7684\u5217)?\u3002$/, function (m, l) {
    var hasAttrs = !!m[3];
    if (l === 'it') return 'Relazione N:M \u00ab' + m[1] + '\u00bb: crea la tabella di associazione ' + m[2] + ', chiave composta dalle due chiavi' + (hasAttrs ? ', attributi come colonne.' : '.');
    return 'N:M relationship \u201c' + m[1] + '\u201d: creates junction table ' + m[2] + ' with a composite key of both foreign keys' + (hasAttrs ? ' and the relationship attributes as columns.' : '.');
  }],
  [/^1:1 \u5173\u7cfb\u300c(.+?)\u300d\uff1a\u5916\u952e\u653e\u5728 (.+?) \u4e2d\u5e76\u52a0\u552f\u4e00\u7ea6\u675f\uff0c\u5f15\u7528 (.+?)\u3002$/, function (m, l) {
    return l === 'it' ? 'Relazione 1:1 \u00ab' + m[1] + '\u00bb: chiave esterna in ' + m[2] + ' con vincolo UNIQUE su ' + m[3] + '.' : '1:1 relationship \u201c' + m[1] + '\u201d: foreign key in ' + m[2] + ' with UNIQUE constraint referencing ' + m[3] + '.';
  }],
  [/^\u4e00\u5143\u5173\u7cfb\u300c(.+?)\u300d\uff1a\u5728 (.+?) \u4e2d\u589e\u52a0\u81ea\u5f15\u7528\u5916\u952e\u3002$/, function (m, l) {
    return l === 'it' ? 'Relazione unaria \u00ab' + m[1] + '\u00bb: aggiunge una chiave esterna ricorsiva in ' + m[2] + '.' : 'Unary relationship \u201c' + m[1] + '\u201d: adds a self-referencing foreign key in ' + m[2] + '.';
  }],
  [/^\u4e00\u5143 N \u5173\u7cfb\u300c(.+?)\u300d\uff1a\u751f\u6210\u5173\u8054\u8868 (.+?)\u3002$/, function (m, l) {
    return l === 'it' ? 'Relazione unaria N \u00ab' + m[1] + '\u00bb: genera la tabella di associazione ' + m[2] + '.' : 'Unary N relationship \u201c' + m[1] + '\u201d: creates junction table ' + m[2] + '.';
  }],
  [/^(\d+) \u5143\u5173\u7cfb\u300c(.+?)\u300d\uff1a\u751f\u6210\u5173\u8054\u8868 (.+?)\uff0c\u5305\u542b\u5168\u90e8\u53c2\u4e0e\u5b9e\u4f53\u7684\u5916\u952e\u3002$/, function (m, l) {
    return l === 'it' ? 'Relazione ' + m[1] + '-aria \u00ab' + m[2] + '\u00bb: tabella di associazione ' + m[3] + ' con tutte le chiavi esterne.' : m[1] + '-ary relationship \u201c' + m[2] + '\u201d: creates junction table ' + m[3] + ' with all participant foreign keys.';
  }],
  [/^\u5b9e\u4f53\u300c(.+?)\u300d\u7f3a\u5c11\u4e3b\u952e\uff08\u8bf7\u52fe\u9009\u4e00\u4e2a\u5c5e\u6027\u4e3a\u300c\u4e3b\u952e\u300d\uff09\u3002$/, function (m, l) {
    return l === 'it' ? 'L\u2019entit\u00e0 \u00ab' + m[1] + '\u00bb non ha una chiave primaria (seleziona un attributo come chiave).' : 'Entity \u201c' + m[1] + '\u201d is missing a primary key (mark an attribute as key).';
  }],
  [/^\u5b9e\u4f53\u540d\u79f0\u91cd\u590d\uff1a\u300c(.+?)\u300d\u3002$/, function (m, l) {
    return l === 'it' ? 'Nome entit\u00e0 duplicato: \u00ab' + m[1] + '\u00bb.' : 'Duplicate entity name: \u201c' + m[1] + '\u201d.';
  }],
  [/^\u5b9e\u4f53\u300c(.+?)\u300d\u6ca1\u6709\u4efb\u4f55\u5c5e\u6027\u3002$/, function (m, l) {
    return l === 'it' ? 'L\u2019entit\u00e0 \u00ab' + m[1] + '\u00bb non ha attributi.' : 'Entity \u201c' + m[1] + '\u201d has no attributes.';
  }],
  [/^\u5b9e\u4f53\u300c(.+?)\u300d\u5b58\u5728\u672a\u547d\u540d\u7684\u5c5e\u6027\u3002$/, function (m, l) {
    return l === 'it' ? 'L\u2019entit\u00e0 \u00ab' + m[1] + '\u00bb contiene un attributo senza nome.' : 'Entity \u201c' + m[1] + '\u201d has an unnamed attribute.';
  }],
  [/^\u5b9e\u4f53\u300c(.+?)\u300d\u4e2d\u5c5e\u6027\u540d\u91cd\u590d\uff1a\u300c(.+?)\u300d\u3002$/, function (m, l) {
    return l === 'it' ? 'Entit\u00e0 \u00ab' + m[1] + '\u00bb: attributo \u00ab' + m[2] + '\u00bb duplicato.' : 'Entity \u201c' + m[1] + '\u201d has duplicate attribute \u201c' + m[2] + '\u201d.';
  }],
  [/^\u5b9e\u4f53\u300c(.+?)\u300d\u4e0a\u7684\u5916\u952e\u300c(.+?)\u300d\u65b9\u5411\u6709\u8bef\uff1a\u5728 1:N \u5173\u7cfb\u300c(.+?)\u300d\u4e2d\uff0c\u5916\u952e\u5e94\u653e\u5728\u6700\u5927\u57fa\u6570\u4e3a 1 \u7684\u4e00\u4fa7\u3002$/, function (m, l) {
    return l === 'it' ? 'Entit\u00e0 \u00ab' + m[1] + '\u00bb: la chiave esterna \u00ab' + m[2] + '\u00bb ha direzione errata; nella relazione 1:N \u00ab' + m[3] + '\u00bb va sul lato con cardinalit\u00e0 massima 1.' : 'Entity \u201c' + m[1] + '\u201d: foreign key \u201c' + m[2] + '\u201d has wrong direction; in 1:N relationship \u201c' + m[3] + '\u201d it belongs on the max-1 side.';
  }],
  [/^\u5f31\u5b9e\u4f53\u300c(.+?)\u300d\u7f3a\u5c11\u6807\u8bc6\u5173\u7cfb\uff1a\u5e94\u901a\u8fc7\u6700\u5927\u57fa\u6570\u4e3a 1 \u7684\u5173\u7cfb\u8fde\u63a5\u5230\u6240\u6709\u8005(?:\uff08\u5f3a\uff09)?\u5b9e\u4f53\u3002$/, function (m, l) {
    return l === 'it' ? 'L\u2019entit\u00e0 debole \u00ab' + m[1] + '\u00bb non ha una relazione identificante (cardinalit\u00e0 massima 1 verso l\u2019entit\u00e0 proprietaria).' : 'Weak entity \u201c' + m[1] + '\u201d lacks an identifying relationship (max cardinality 1 to its owner entity).';
  }],
  [/^\u5f31\u5b9e\u4f53\u300c(.+?)\u300d\u7684\u6807\u8bc6\u5173\u7cfb\u300c(.+?)\u300d\u6700\u5c0f\u57fa\u6570\u4e3a 0\uff0c\u5efa\u8bae\u6539\u4e3a \(1,1\) \u4ee5\u8868\u793a\u5fc5\u987b\u4f9d\u9644\u4e8e\u6240\u6709\u8005\u5b9e\u4f53\u3002$/, function (m, l) {
    return l === 'it' ? 'Entit\u00e0 debole \u00ab' + m[1] + '\u00bb: la relazione identificante \u00ab' + m[2] + '\u00bb ha min=0; usa (1,1) per la dipendenza obbligatoria.' : 'Weak entity \u201c' + m[1] + '\u201d: identifying relationship \u201c' + m[2] + '\u201d has min=0; consider (1,1) for mandatory existence.';
  }],
  [/^\u5f31\u5b9e\u4f53\u300c(.+?)\u300d\u6ca1\u6709\u8bbe\u7f6e\u90e8\u5206\u952e\uff08\u90e8\u5206\u952e\u7528\u4e8e\u533a\u5206\u540c\u4e00\u6240\u6709\u8005\u4e0b\u7684\u5b9e\u4f8b\uff09\u3002$/, function (m, l) {
    return l === 'it' ? 'L\u2019entit\u00e0 debole \u00ab' + m[1] + '\u00bb non ha una chiave parziale.' : 'Weak entity \u201c' + m[1] + '\u201d has no partial key.';
  }],
  [/^\u5b9e\u4f53\u300c(.+?)\u300d\u4f7f\u7528\u590d\u5408\u4e3b\u952e\uff08(.+?)\uff09\u3002$/, function (m, l) {
    return l === 'it' ? 'L\u2019entit\u00e0 \u00ab' + m[1] + '\u00bb usa una chiave composta (' + m[2] + ').' : 'Entity \u201c' + m[1] + '\u201d uses a composite primary key (' + m[2] + ').';
  }],
  [/^\u5b9e\u4f53\u300c(.+?)\u300d\u4f7f\u7528\u590d\u5408\u4e3b\u952e\uff1a(.+?)\u3002$/, function (m, l) {
    return l === 'it' ? 'Entit\u00e0 \u00ab' + m[1] + '\u00bb: chiave primaria composta: ' + m[2] + '.' : 'Entity \u201c' + m[1] + '\u201d uses composite primary key: ' + m[2] + '.';
  }],
  [/^\u591a\u503c\u5c5e\u6027\u300c(.+?)\u300d\u5728\u91cd\u6784\u65f6\u4f1a\u751f\u6210\u72ec\u7acb\u7684\u8868\u3002$/, function (m, l) {
    return l === 'it' ? 'L\u2019attributo multivalore \u00ab' + m[1] + '\u00bb genera una tabella dedicata.' : 'Multi-valued attribute \u201c' + m[1] + '\u201d becomes a separate table.';
  }],
  [/^\u590d\u5408\u5c5e\u6027\u300c(.+?)\u300d\u5728\u91cd\u6784\u65f6\u4f1a\u5c55\u5f00\u4e3a\u591a\u5217\u3002$/, function (m, l) {
    return l === 'it' ? 'L\u2019attributo composto \u00ab' + m[1] + '\u00bb viene appiattito in pi\u00f9 colonne.' : 'Composite attribute \u201c' + m[1] + '\u201d flattens into multiple columns.';
  }],
  [/^\u5173\u7cfb\u300c(.+?)\u300d\u4e24\u6b21\u8fde\u63a5\u5b9e\u4f53\u300c(.+?)\u300d\u4f46\u6ca1\u6709\u8bbe\u7f6e\u89d2\u8272\u540d\uff0c\u8bed\u4e49\u4f1a\u4e0d\u660e\u786e\u3002$/, function (m, l) {
    return l === 'it' ? 'La relazione \u00ab' + m[1] + '\u00bb collega due volte \u00ab' + m[2] + '\u00bb senza nomi di ruolo.' : 'Relationship \u201c' + m[1] + '\u201d connects \u201c' + m[2] + '\u201d twice without role names.';
  }],
  [/^ISA \u5b50\u5b9e\u4f53\u300c(.+?)\u300d\u6ca1\u6709\u81ea\u5df1\u7684\u5c5e\u6027\uff0c\u751f\u6210\u7684\u8868\u53ea\u6709\u7ee7\u627f\u7684\u4e3b\u952e\u3002$/, function (m, l) {
    return l === 'it' ? 'L\u2019entit\u00e0 figlia \u00ab' + m[1] + '\u00bb non ha attributi propri: la tabella contiene solo la chiave ereditata.' : 'ISA child \u201c' + m[1] + '\u201d has no own attributes; its table holds only the inherited key.';
  }],
  [/^\u5f31\u5b9e\u4f53\u300c(.+?)\u300d\uff1a\u4e3b\u952e = \u6240\u6709\u8005\u300c(.+?)\u300d\u4e3b\u952e \+ \u90e8\u5206\u952e\uff08(.+?)\uff09\u3002$/, function (m, l) {
    return l === 'it' ? 'Entit\u00e0 debole \u00ab' + m[1] + '\u00bb: chiave = chiave di \u00ab' + m[2] + '\u00bb + chiave parziale (' + m[3] + ').' : 'Weak entity \u201c' + m[1] + '\u201d: primary key = owner \u201c' + m[2] + '\u201d key + partial key (' + m[3] + ').';
  }],
  [/^\u591a\u503c\u5c5e\u6027\u300c(.+?)\u300d\u751f\u6210\u72ec\u7acb\u8868 (.+?)\uff08\u4e3b\u952e = \u5b9e\u4f53\u4e3b\u952e \+ value\uff09(.*)$/, function (m, l) {
    return l === 'it' ? 'Attributo multivalore \u00ab' + m[1] + '\u00bb: crea tabella ' + m[2] + ' (chiave = chiave entit\u00e0 + value).' : 'Multi-valued attribute \u201c' + m[1] + '\u201d: creates table ' + m[2] + ' (key = entity key + value).';
  }],
  [/^\u5b9e\u4f53\u300c(.+?)\u300d\u7f3a\u5c11\u4e3b\u952e\uff0c\u4f7f\u7528\u4ee3\u7406\u952e id\u3002$/, function (m, l) {
    return l === 'it' ? 'Entit\u00e0 \u00ab' + m[1] + '\u00bb senza chiave: usa la chiave surrogata id.' : 'Entity \u201c' + m[1] + '\u201d has no key; uses surrogate key id.';
  }],
  [/^\u5b9e\u4f53\u300c(.+?)\u300d\u6ca1\u6709\u4e3b\u952e\uff0c\u5df2\u751f\u6210\u4ee3\u7406\u4e3b\u952e id\u3002$/, function (m, l) {
    return l === 'it' ? 'Entit\u00e0 \u00ab' + m[1] + '\u00bb senza chiave primaria: aggiunta chiave surrogata id.' : 'Entity \u201c' + m[1] + '\u201d has no primary key; generated surrogate key id.';
  }],
  [/^\u96c6\u5408\u300c(.+?)\u300d\u7684\u552f\u4e00\u5b57\u6bb5\u4f1a\u751f\u6210\u552f\u4e00\u7d22\u5f15\uff1a(.+?)\u3002$/, function (m, l) {
    return l === 'it' ? 'I campi unici della collezione \u00ab' + m[1] + '\u00bb generano un indice unico: ' + m[2] + '.' : 'Unique fields of collection \u201c' + m[1] + '\u201d produce a unique index: ' + m[2] + '.';
  }]
];

/* 英文源文案的句式（用于 translatER 这类英文界面） */
const PATTERNS_EN:Pattern[] = [
  [/^Table (.+) has no name\.$/, function (m, l) { return l === 'it' ? 'La tabella ' + m[1] + ' non ha nome.' : '\u8868 ' + m[1] + ' \u6ca1\u6709\u540d\u5b57\u3002'; }],
  [/^Table name "(.+)" is duplicated\.$/, function (m, l) { return l === 'it' ? 'Il nome tabella \u00ab' + m[1] + '\u00bb \u00e8 duplicato.' : '\u8868\u540d\u300c' + m[1] + '\u300d\u91cd\u590d\u3002'; }],
  [/^Table "(.+)" has no matching entity or relationship in the ER model \(case-insensitive\)\.$/, function (m, l) { return l === 'it' ? 'La tabella \u00ab' + m[1] + '\u00bb non corrisponde a nessuna entit\u00e0 o relazione del modello ER (senza distinzione di maiuscole).' : '\u8868\u300c' + m[1] + '\u300d\u5728 ER \u6a21\u578b\u91cc\u627e\u4e0d\u5230\u5bf9\u5e94\u7684\u5b9e\u4f53\u6216\u5173\u7cfb\uff08\u4e0d\u533a\u5206\u5927\u5c0f\u5199\uff09\u3002'; }],
  [/^Table "(.+)" has no attributes yet\.$/, function (m, l) { return l === 'it' ? 'La tabella \u00ab' + m[1] + '\u00bb non ha ancora attributi.' : '\u8868\u300c' + m[1] + '\u300d\u8fd8\u6ca1\u6709\u5c5e\u6027\u3002'; }],
  [/^Table "(.+)" contains an empty attribute name\.$/, function (m, l) { return l === 'it' ? 'La tabella \u00ab' + m[1] + '\u00bb contiene un attributo senza nome.' : '\u8868\u300c' + m[1] + '\u300d\u91cc\u6709\u7a7a\u540d\u5c5e\u6027\u3002'; }],
  [/^Table "(.+)": attribute "(.+)" is duplicated\.$/, function (m, l) { return l === 'it' ? 'Tabella \u00ab' + m[1] + '\u00bb: attributo \u00ab' + m[2] + '\u00bb duplicato.' : '\u8868\u300c' + m[1] + '\u300d\uff1a\u5c5e\u6027\u300c' + m[2] + '\u300d\u91cd\u590d\u3002'; }],
  [/^Table "(.+)" has no primary key \(PK\) yet\.$/, function (m, l) { return l === 'it' ? 'La tabella \u00ab' + m[1] + '\u00bb non ha ancora una chiave (PK).' : '\u8868\u300c' + m[1] + '\u300d\u8fd8\u6ca1\u6709\u4e3b\u952e\uff08PK\uff09\u3002'; }],
  [/^Table "(.+)": attribute "(.+)" does not exist in the ER entity\/relationship\. \(FK columns are exempt\.\)$/, function (m, l) { return l === 'it' ? 'Tabella \u00ab' + m[1] + '\u00bb: l\u2019attributo \u00ab' + m[2] + '\u00bb non esiste nell\u2019entit\u00e0/relazione ER (le colonne FK sono escluse).' : '\u8868\u300c' + m[1] + '\u300d\uff1a\u5c5e\u6027\u300c' + m[2] + '\u300d\u5728 ER \u5b9e\u4f53/\u5173\u7cfb\u91cc\u4e0d\u5b58\u5728\uff08FK \u5217\u4e0d\u53c2\u4e0e\u6bd4\u5bf9\uff09\u3002'; }],
  [/^Table "(.+)" is missing attribute "(.+)" from the ER model\.$/, function (m, l) { return l === 'it' ? 'Alla tabella \u00ab' + m[1] + '\u00bb manca l\u2019attributo \u00ab' + m[2] + '\u00bb del modello ER.' : '\u8868\u300c' + m[1] + '\u300d\u7f3a\u5c11 ER \u6a21\u578b\u91cc\u7684\u5c5e\u6027\u300c' + m[2] + '\u300d\u3002'; }],
  [/^The model has (\d+) names not present in the schema: (.+)\.$/, function (m, l) { return l === 'it' ? 'Il modello ha ' + m[1] + ' nomi non presenti nello schema: ' + m[2] + '.' : '\u6a21\u578b\u91cc\u6709 ' + m[1] + ' \u4e2a\u540d\u5b57\u672a\u51fa\u73b0\u5728\u6a21\u5f0f\u91cc\uff1a' + m[2] + '\u3002'; }],
  [/^No tables yet \u2014 press \+ Table or import a model\.$/, function (_m, l) { return l === 'it' ? 'Nessuna tabella \u2014 premi + Table o importa un modello.' : '\u8fd8\u6ca1\u6709\u8868 \u2014 \u70b9\u300c+ Table\u300d\u6216\u5bfc\u5165\u4e00\u4e2a\u6a21\u578b\u3002'; }],
  [/^Errors: (\d+)(, (\d+) warnings)?$/, function (m, l) { return l === 'it' ? 'Errori: ' + m[1] + (m[3] ? ', ' + m[3] + ' avvisi' : '') : '\u9519\u8bef ' + m[1] + ' \u5904' + (m[3] ? '\uff0c\u8b66\u544a ' + m[3] + ' \u5904' : ''); }],
  [/^No errors, (\d+) warnings$/, function (m, l) { return l === 'it' ? 'Nessun errore, ' + m[1] + ' avvisi' : '\u6ca1\u6709\u9519\u8bef\uff0c\u8b66\u544a ' + m[1] + ' \u5904'; }],
  [/^Looks good \u2014 ready to export$/, function (_m, l) { return l === 'it' ? 'Tutto ok \u2014 pronto da esportare' : '\u6ca1\u6709\u95ee\u9898 \u2014 \u53ef\u4ee5\u5bfc\u51fa\u4e86'; }]
];
function patternTranslateEn(base:string) {
  for (var i = 0; i < PATTERNS_EN.length; i++) {
    var m = PATTERNS_EN[i][0].exec(base);
    if (m) return PATTERNS_EN[i][1](m, lang);
  }
  return null;
}

function patternTranslate(base:string,target=lang) {
  for (var i = 0; i < PATTERNS.length; i++) {
    var m = PATTERNS[i][0].exec(base);
    if (m) return PATTERNS[i][1](m, target);
  }
  return null;
}

// Scope short labels to editor chrome. Identical project or field names
// must remain verbatim in every locale.
const modes=new Map([
  ['FULL',['Full','Completo','完整']],
  ['BASIC',['Basic','Base','基础']],
  ['DOCUMENTS',['Documents','Documenti','文档']],
  ['ER → schema',['ER to schema','Da ER a schema','ER 转模式']],
  ['basic · 关系代数',['Basic · Relational algebra','Base · Algebra relazionale','基础 · 关系代数']]
])
function toolLabel(el:Element|null,value:string){
  const key=value.trim()
  if(key==='File'&&el?.closest('.tool-bar .dd-file-sum'))return lang==='zh'?'文件':'File'
  const mode=modes.get(key)
  if(mode&&el?.matches('.tool-title .tool-mode'))return mode[lang==='zh'?2:lang==='it'?1:0]
}

function doText(node:Node) {
  var skipped = skip(node);
  if (skipped) return;
  var raw = node.nodeValue;
  if (!raw || !/[^\s]/.test(raw)) return;
  if (lastText.get(node)!==raw) origText.set(node, raw);
  const base = origText.get(node) || raw;
  var out = base;
  {
    var isCJK = /[\u3400-\u9fff]/.test(base);
    var val = toolLabel(node.parentElement,base) ?? lookup(mapOf('texts'), base);
    if (val == null && !skipped && lang !== 'zh') val = patternTranslate(base.trim());
    if (val == null && !skipped && lang !== 'en' && !isCJK) val = patternTranslateEn(base.trim());
    // Checks use whole-message templates. The captures in PATTERNS are literal
    // user data (including mixed-language identifiers), never dictionary keys.
    const message = node.parentElement?.closest('[data-check-message],.schema-note,.schema-warnings,.nk-resolution')
    if (val == null && !message && !skipped && isCJK && base.trim().length >= 2) {
      var frag = fragReplace(base);
      if (frag !== base) val = frag;
    }
    if (val != null) {
      // 沿用原文的首尾空白，避免拼接处粘连
      var lead = /^\s*/.exec(base)![0];
      var trail = /\s*$/.exec(base)![0];
      out = val;
      if (lead) out = lead + out.replace(/^\s+/, '');
      if (trail) out = out.replace(/\s+$/, '') + trail;
    }
  }
  lastText.set(node,out);
  if (node.nodeValue !== out) node.nodeValue = out;
}

function doAttrs(el:Element) {
  if (skip(el)) return;
  var map = mapOf('attrs');
  let saved:TextMap|undefined,rendered:TextMap|undefined;
  for (var i = 0; i < ATTRS.length; i++) {
    var name = ATTRS[i];
    if (!el.hasAttribute || !el.hasAttribute(name)) continue;
    if (!saved) {
      rendered=lastAttr.get(el)
      if(!rendered){rendered={};lastAttr.set(el,rendered)}
      saved = origAttr.get(el);
      if (!saved) { saved = {}; origAttr.set(el, saved); }
    }
    var cur = el.getAttribute(name)!;
    // Preserve new application values such as live room status and project titles.
    if(rendered?.[name]!==cur)saved[name]=cur
    var base = saved[name];
    var out = base;
    {
      var v = (name==='aria-label'?toolLabel(el,base):undefined) ?? lookup(map, base);
      if (v == null && /[\u3400-\u9fff]/.test(base) && base.trim().length <= 60) {
        var fa = fragReplace(base);
        if (fa !== base) v = fa;
      }
      if (v != null) out = v;
    }
    rendered![name]=out
    if (cur !== out) el.setAttribute(name, out);
  }
}

function walk(root:Node) {
  if (!root) return;
  if (root.nodeType === 3) { doText(root); return; }
  if (!(root instanceof Element)) return;
  // Descendants are already excluded by skip(). Prune here before
  // traversing the entire model after unrelated UI mutations.
  if (root.hasAttribute('data-i18n-skip')) return;
  doAttrs(root);
  var child = root.firstChild;
  while (child) {
    var next = child.nextSibling;
    walk(child);
    child = next;
  }
}


function setLang(next:string) {
  if (next !== 'zh' && next !== 'en' && next !== 'it') return;
  lang = next;
  saveLang(lang);
  document.documentElement.lang = lang === 'zh' ? 'zh-CN' : (lang === 'it' ? 'it' : 'en');
  pending.clear();
  applying = true;
  try { walk(document.body); } finally { applying = false; }
  try { window.dispatchEvent(new CustomEvent('ddb:lang', { detail: { lang: lang } })); } catch (e) { }
}

// Track only changed subtrees. A snap guide, peer pointer or minimap frame
// must not restart translation of every label in a large workspace.
const pending=new Set<Node>()
let observer:MutationObserver|undefined
function translatePending(){
  const dirty=new Set(pending)
  pending.clear()
  for(const node of dirty){
    if(!node.isConnected)continue
    let parent=node.parentNode
    while(parent&&!dirty.has(parent))parent=parent.parentNode
    if(!parent)walk(node)
  }
}
function schedule(){
  if(scheduled||applying||!pending.size||document.hidden)return
  scheduled=true
  requestAnimationFrame(()=>{
    scheduled=false
    if(document.hidden)return
    translatePending()
  })
}
function observe(records:MutationRecord[],immediate=false){
  // Keyed canvas mounts produce thousands of adjacent records on the
  // same skipped layer. The observer never changes tree membership here.
  let ignored:Node|undefined
  for(const record of records){
    const target=record.target
    if(target===ignored||!target.isConnected)continue
    if(target instanceof HTMLElement && (target.id==='erNodes'||target.id==='erAttrNodes') &&
       target.hasAttribute('data-i18n-skip')){ignored=target;continue}
    if(record.type==='childList'&&!record.addedNodes.length)continue
    if(record.type==='characterData'&&lastText.get(target)===target.nodeValue)continue
    if(skip(target)){ignored=target;continue}
    if(record.type==='characterData')pending.add(target)
    else if(record.type==='attributes'&&target instanceof Element)doAttrs(target)
    else for(const child of record.addedNodes)if(child.isConnected)pending.add(child)
  }
  // Detached editors must not be retained while their tab is backgrounded.
  if(document.hidden&&pending.size){pending.clear();pending.add(document.body)}
  if(immediate)translatePending()
  else schedule()
}

function boot() {
  lang = readLang();
  document.documentElement.lang = lang === 'zh' ? 'zh-CN' : (lang === 'it' ? 'it' : 'en');
  pending.clear();
  applying = true;
  try { walk(document.body); } finally { applying = false; }

  if (window.MutationObserver && document.body) {
    observer=new MutationObserver(records=>observe(records))
    observer.observe(document.body,{childList:true,subtree:true,characterData:true,attributes:true,attributeFilter:ATTRS})
    document.addEventListener('visibilitychange',schedule)
  }
  Object.assign(window,{DDB_I18N:{
    get lang() { return lang; },
    check(value:string,target:string) {
      // Only whole-message templates may translate model diagnostics.
      if(target==='zh')return value
      return patternTranslate(value,target)??lookup(dictFor(target).texts,value)??value
    },
    text(value:unknown) {
      const node = document.createTextNode(String(value));
      doText(node);
      return node.nodeValue;
    },
    setLang: setLang,
    translate: function () { walk(document.body); },
    // A route may be committed inside rAF, after this frame's observer turn.
    // Drain only pending UI mutations before measuring the destination title.
    flush() { if(observer)observe(observer.takeRecords(),true); },
    retranslate: function (el:Element) { if (el) walk(el); },
    available: Object.keys(DICT).filter(function (k) { return k !== 'zh' && DICT[k] && DICT[k].texts; })
  }});
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
else boot();
export {}
