#!/usr/bin/env node
/**
 * Build-time trilingual i18n completeness auditor (zero dependencies).
 * Scans next/*.ts for t('en','it','zh') / WS.t(...) / tr(...) calls and
 * assets/js/i18n-dict.js for missing, empty, duplicate, or placeholder-mismatched entries.
 *
 * Usage:
 *   node tools/check-i18n.mjs --report   (always exits 0)
 *   node tools/check-i18n.mjs --strict   (exits 1 on errors: empty/missing args, broken placeholders, dict issues)
 *   node tools/check-i18n.mjs --json     (outputs machine-readable JSON report)
 */
import {readdirSync, readFileSync, existsSync} from 'node:fs'
import {join, resolve, relative} from 'node:path'
import vm from 'node:vm'

const ROOT = resolve(import.meta.dirname, '..')
const NEXT_DIR = join(ROOT, 'next')
const DICT_PATH = join(ROOT, 'assets', 'js', 'i18n-dict.js')

const args = new Set(process.argv.slice(2))
const STRICT = args.has('--strict')
const JSON_OUT = args.has('--json')

// Short acronyms, technical identifiers, SQL/NoSQL keywords, and brand names
// that are legitimately identical across English, Italian, and Chinese.
const TECHNICAL_ALLOWLIST = new Set([
  'SQL', 'DDL', 'DML', 'ER', 'EER', 'PK', 'FK', 'UK', 'CK', 'ID', 'UUID', 'URI', 'URL',
  'JSON', 'JSONB', 'BSON', 'CSV', 'TSV', 'SVG', 'PNG', 'JPG', 'PDF', 'ZIP', 'YAML', 'XML', 'HTML', 'CSS',
  '1NF', '2NF', '3NF', '4NF', '5NF', 'BCNF', 'NF', 'FD', 'FDS', 'ISA', 'OK', 'TTL', 'ESR', 'RA',
  'DB', 'DBMS', 'RDBMS', 'NOSQL', 'CRUD', 'ACID', 'OLTP', 'OLAP', 'ETL', 'API', 'CLI', 'UI', 'UX', 'PWA', 'DOM',
  'P2P', 'WEBRTC', 'WEBDAV', 'DOCKER', 'HTTP', 'HTTPS', 'UTC', 'ISO', 'SHA', 'AES', 'ASCII', 'UTF-8', 'UTF8',
  'NKDB', 'DEEPDB', 'DESIGNER', 'TRANSLATER', 'NOER', 'DESIGNQT', 'SQLITE', 'POSTGRESQL', 'POSTGRES', 'MYSQL', 'MONGODB', 'MONGOOSE',
  'MARKDOWN', 'MERMAID', 'GRAPHVIZ', 'LATEX', 'TYPESCRIPT', 'JAVASCRIPT', 'OBJECTID',
  'BTREE', 'HASH', 'GIN', 'GIST', 'ASC', 'DESC', 'CHECK', 'DEFAULT', 'UNIQUE', 'INDEX', 'NULL', 'NOT NULL',
  'PRIMARY KEY', 'FOREIGN KEY', 'ON DELETE', 'ON UPDATE', 'CASCADE', 'RESTRICT', 'NO ACTION', 'SET NULL', 'SET DEFAULT',
  'CHASE', 'MIN', 'MAX', 'AVG', 'SUM', 'COUNT', 'TEXT', 'INT', 'BIGINT', 'VARCHAR', 'BOOLEAN', 'DATE', 'TIMESTAMP', 'DECIMAL', 'BLOB',
  'CTRL', 'ALT', 'SHIFT', 'ESC', 'TAB', 'ENTER', 'DELETE', 'BACKSPACE', 'F2', 'ZOOM', 'LINK', 'NODE', 'SCHEMA', 'REPORT'
])

function isAllowedIdentical(text) {
  const s = text.trim()
  if (!s) return true
  // Pure symbols, numbers, punctuation, operators, math symbols, arrows, or short <= 2 char tokens
  if (!/[A-Za-z]/.test(s)) return true
  if (s.length <= 2) return true
  const upper = s.toUpperCase()
  if (TECHNICAL_ALLOWLIST.has(upper)) return true
  // Strip punctuation/placeholders and check if every remaining alpha token is an acronym/technical term
  const cleaned = s.replace(/\{[0-9a-zA-Z_]+\}|%(?:\d+\$)?[sdifuxXoO]|\$\{[^}]*\}/g, ' ')
  const tokens = cleaned.match(/[A-Za-z][A-Za-z0-9_-]*/g)
  if (!tokens || !tokens.length) return true
  if (tokens.every(tok => TECHNICAL_ALLOWLIST.has(tok.toUpperCase()) || /^[A-Z0-9_-]{1,5}$/.test(tok))) {
    return true
  }
  return false
}

function extractPlaceholders(text) {
  const found = []
  const re = /\{[0-9a-zA-Z_]+\}|%(?:\d+\$)?[sdifuxXoO]/g
  let m
  while ((m = re.exec(text)) !== null) found.push(m[0])
  return found.sort()
}

function lineAt(source, index) {
  let line = 1
  for (let i = 0; i < index; i++) if (source.charCodeAt(i) === 10) line++
  return line
}

/**
 * Decode a single JS string literal token ('...', "...", or static `...`).
 * Returns { ok: true, value, exprCount } or { ok: false }.
 */
function evalStringExpr(expr) {
  const src = expr.trim()
  if (!src) return { ok: false }
  let i = 0
  let out = ''
  let exprCount = 0
  let sawPart = false

  while (i < src.length) {
    while (i < src.length && /\s/.test(src[i])) i++
    if (i >= src.length) break
    const ch = src[i]
    if (ch === "'" || ch === '"') {
      const quote = ch
      i++
      let part = ''
      while (i < src.length && src[i] !== quote) {
        if (src[i] === '\\' && i + 1 < src.length) {
          const next = src[i + 1]
          if (next === 'n') part += '\n'
          else if (next === 'r') part += '\r'
          else if (next === 't') part += '\t'
          else if (next === 'u' && src[i + 2] === '{') {
            const close = src.indexOf('}', i + 3)
            if (close > i + 3) {
              part += String.fromCodePoint(parseInt(src.slice(i + 3, close), 16))
              i = close + 1
              continue
            }
          } else if (next === 'u' && /^[0-9a-fA-F]{4}$/.test(src.slice(i + 2, i + 6))) {
            part += String.fromCharCode(parseInt(src.slice(i + 2, i + 6), 16))
            i += 6
            continue
          } else {
            part += next
          }
          i += 2
        } else {
          part += src[i++]
        }
      }
      if (src[i] !== quote) return { ok: false }
      i++
      out += part
      sawPart = true
    } else if (ch === '`') {
      i++
      let part = ''
      while (i < src.length && src[i] !== '`') {
        if (src[i] === '\\' && i + 1 < src.length) {
          const next = src[i + 1]
          part += next === 'n' ? '\n' : next === 't' ? '\t' : next
          i += 2
        } else if (src[i] === '$' && src[i + 1] === '{') {
          i += 2
          let depth = 1
          while (i < src.length && depth > 0) {
            if (src[i] === '{') depth++
            else if (src[i] === '}') depth--
            i++
          }
          exprCount++
          part += `{__tpl_${exprCount}__}`
        } else {
          part += src[i++]
        }
      }
      if (src[i] !== '`') return { ok: false }
      i++
      out += part
      sawPart = true
    } else {
      return { ok: false }
    }
    while (i < src.length && /\s/.test(src[i])) i++
    if (i < src.length) {
      if (src[i] === '+') {
        i++
      } else {
        return { ok: false }
      }
    }
  }
  return sawPart ? { ok: true, value: out, exprCount } : { ok: false }
}

/**
 * Scan TS source code for trilingual calls: t(...), tr(...), WS.t(...).
 * Properly skips comments, string/template literals, and function/type declarations.
 */
function extractCalls(source) {
  const calls = []
  const n = source.length
  let i = 0
  let prevWord = ''
  let prevChar = ''

  function isIdentStart(c) { return /[A-Za-z_$]/.test(c) }
  function isIdentPart(c) { return /[A-Za-z0-9_$]/.test(c) }

  while (i < n) {
    const ch = source[i]
    // Line comment
    if (ch === '/' && source[i + 1] === '/') {
      i += 2
      while (i < n && source[i] !== '\n') i++
      continue
    }
    // Block comment
    if (ch === '/' && source[i + 1] === '*') {
      i += 2
      while (i < n && !(source[i] === '*' && source[i + 1] === '/')) i++
      i += 2
      continue
    }
    // String literal
    if (ch === "'" || ch === '"') {
      const q = ch
      i++
      while (i < n && source[i] !== q) {
        if (source[i] === '\\') i += 2
        else i++
      }
      i++
      prevWord = ''
      prevChar = q
      continue
    }
    // Template literal
    if (ch === '`') {
      i++
      while (i < n && source[i] !== '`') {
        if (source[i] === '\\') i += 2
        else if (source[i] === '$' && source[i + 1] === '{') {
          i += 2
          let depth = 1
          while (i < n && depth > 0) {
            if (source[i] === '{') depth++
            else if (source[i] === '}') depth--
            else if (source[i] === "'" || source[i] === '"') {
              const q = source[i++]
              while (i < n && source[i] !== q) i += source[i] === '\\' ? 2 : 1
            }
            i++
          }
        } else i++
      }
      i++
      prevWord = ''
      prevChar = '`'
      continue
    }
    // Identifier
    if (isIdentStart(ch)) {
      const start = i
      i++
      while (i < n && isIdentPart(source[i])) i++
      const word = source.slice(start, i)
      let j = i
      while (j < n && (source[j] === ' ' || source[j] === '\t')) j++

      const isWsT = word === 'WS' && source[j] === '.' && source[j + 1] === 't' && !isIdentPart(source[j + 2] || '')
      let callee = null
      let openParen = -1
      if (isWsT) {
        let k = j + 2
        while (k < n && (source[k] === ' ' || source[k] === '\t')) k++
        if (source[k] === '(') {
          callee = 'WS.t'
          openParen = k
        }
      } else if ((word === 't' || word === 'tr') && source[j] === '(') {
        const isDecl = prevWord === 'function' || prevWord === 'const' || prevWord === 'let' || prevWord === 'var' || prevWord === 'type'
        const isMember = prevChar === '.' || prevChar === '?'
        if (!isDecl && !isMember) {
          callee = word
          openParen = j
        }
      }

      if (callee && openParen >= 0) {
        // Parse balanced argument list
        const argsList = []
        let k = openParen + 1
        let argStart = k
        let depthP = 0, depthB = 0, depthC = 0
        let valid = false
        while (k < n) {
          const c = source[k]
          if (c === '/' && source[k + 1] === '/') {
            k += 2; while (k < n && source[k] !== '\n') k++; continue
          }
          if (c === '/' && source[k + 1] === '*') {
            k += 2; while (k < n && !(source[k] === '*' && source[k + 1] === '/')) k++; k += 2; continue
          }
          if (c === "'" || c === '"') {
            const q = c; k++
            while (k < n && source[k] !== q) k += source[k] === '\\' ? 2 : 1
            k++; continue
          }
          if (c === '`') {
            k++
            while (k < n && source[k] !== '`') {
              if (source[k] === '\\') k += 2
              else if (source[k] === '$' && source[k + 1] === '{') {
                k += 2; let d = 1
                while (k < n && d > 0) { if (source[k] === '{') d++; else if (source[k] === '}') d--; k++ }
              } else k++
            }
            k++; continue
          }
          if (c === '(') depthP++
          else if (c === ')') {
            if (depthP === 0 && depthB === 0 && depthC === 0) {
              const tail = source.slice(argStart, k).trim()
              if (tail || argsList.length > 0) argsList.push(tail)
              valid = true
              break
            }
            depthP--
          } else if (c === '[') depthB++
          else if (c === ']') depthB--
          else if (c === '{') depthC++
          else if (c === '}') depthC--
          else if (c === ',' && depthP === 0 && depthB === 0 && depthC === 0) {
            argsList.push(source.slice(argStart, k).trim())
            argStart = k + 1
          }
          k++
        }
        // Skip type annotations / arrow function definitions like t:(en:string,it:string,zh:string)=>string
        let after = k + 1
        while (after < n && /\s/.test(source[after])) after++
        const looksLikeSig = source.slice(after, after + 2) === '=>' || source[after] === '{' ||
          argsList.some(a => /^[A-Za-z_$]\w*\s*\??\s*:/.test(a))
        if (valid && !looksLikeSig) {
          calls.push({ callee, line: lineAt(source, start), args: argsList })
          // Advance past the callee token only (nested calls inside args can still be scanned)
          i = openParen + 1
          prevWord = ''
          prevChar = '('
          continue
        }
      }
      prevWord = word
      prevChar = word[word.length - 1]
      continue
    }
    if (!/\s/.test(ch)) {
      prevWord = ''
      prevChar = ch
    }
    i++
  }
  return calls
}

function scanTsFiles() {
  const files = readdirSync(NEXT_DIR)
    .filter(f => f.endsWith('.ts') && !f.endsWith('.d.ts'))
    .sort()

  let totalCalls = 0
  const errors = []
  const warnings = []

  for (const file of files) {
    const abs = join(NEXT_DIR, file)
    const rel = relative(ROOT, abs).replaceAll('\\', '/')
    const src = readFileSync(abs, 'utf8')
    const calls = extractCalls(src)

    for (const call of calls) {
      const evaluated = call.args.map(evalStringExpr)
      const staticCount = evaluated.filter(e => e.ok).length

      // Skip spread-forwarded wrapper calls like WS.t(...args)
      if (call.args.some(a => a.startsWith('...'))) continue

      // Filter out non-i18n helper calls named t(...) / tr(...) such as t(node) or tr(row)
      if (call.callee !== 'WS.t') {
        if (call.args.length === 1 && staticCount === 0) continue
        if (call.args.length > 3) continue
        if (staticCount === 0) continue
        // Require at least 2 arguments for bare t/tr unless it looks explicitly broken (e.g. 2 string args missing 3rd)
        if (call.args.length === 1) continue
      }

      totalCalls++

      // (a) Missing / empty language arguments
      if (call.args.length < 3) {
        errors.push({
          file: rel,
          line: call.line,
          kind: 'missing-arg',
          message: `${call.callee}(...) has only ${call.args.length} argument(s); expected 3 (EN, IT, ZH)`
        })
        continue
      }

      const [enEval, itEval, zhEval] = evaluated
      const labels = ['EN', 'IT', 'ZH']
      let hasEmpty = false
      for (let idx = 0; idx < 3; idx++) {
        const ev = evaluated[idx]
        if (ev.ok && ev.value.trim() === '') {
          hasEmpty = true
          errors.push({
            file: rel,
            line: call.line,
            kind: 'empty-arg',
            message: `${call.callee}(...) has empty ${labels[idx]} translation`
          })
        }
      }
      if (hasEmpty) continue

      // (c) Mismatched placeholders across EN / IT / ZH
      if (enEval.ok && itEval.ok && zhEval.ok) {
        const pEn = extractPlaceholders(enEval.value)
        const pIt = extractPlaceholders(itEval.value)
        const pZh = extractPlaceholders(zhEval.value)
        const sigEn = pEn.join('|')
        const sigIt = pIt.join('|')
        const sigZh = pZh.join('|')
        if (sigEn !== sigIt || sigEn !== sigZh) {
          errors.push({
            file: rel,
            line: call.line,
            kind: 'placeholder-mismatch',
            message: `Placeholder mismatch EN=[${pEn.join(', ')}] IT=[${pIt.join(', ')}] ZH=[${pZh.join(', ')}]`
          })
        }

        // (b) Identical English text accidentally pasted into ZH or IT
        const enText = enEval.value.trim()
        const itText = itEval.value.trim()
        const zhText = zhEval.value.trim()
        if (!isAllowedIdentical(enText)) {
          if (enText === zhText) {
            warnings.push({
              file: rel,
              line: call.line,
              kind: 'identical-en-zh',
              message: `ZH matches EN verbatim: "${enText.slice(0, 70)}"`
            })
          }
          if (enText === itText) {
            warnings.push({
              file: rel,
              line: call.line,
              kind: 'identical-en-it',
              message: `IT matches EN verbatim: "${enText.slice(0, 70)}"`
            })
          }
        }
      }
    }
  }

  return { filesScanned: files.length, totalCalls, errors, warnings }
}

/**
 * Scan assets/js/i18n-dict.js for duplicate keys, empty values, missing cross-language keys, and placeholder mismatches.
 */
function scanI18nDict() {
  const errors = []
  const warnings = []
  if (!existsSync(DICT_PATH)) {
    errors.push({ file: 'assets/js/i18n-dict.js', line: 1, kind: 'dict-missing', message: 'i18n-dict.js not found' })
    return { entries: 0, errors, warnings }
  }

  const raw = readFileSync(DICT_PATH, 'utf8')
  const rel = relative(ROOT, DICT_PATH).replaceAll('\\', '/')

  // Detect duplicate keys inside each language/section block by scanning raw lines
  const lines = raw.split(/\r?\n/)
  let curLang = null
  let curSection = null
  const seenKeys = new Map()
  for (let i = 0; i < lines.length; i++) {
    const ln = lines[i]
    if (/^\};/.test(ln)) break
    const langM = /^\s*"(zh|en|it)"\s*:\s*\{/.exec(ln)
    if (langM) { curLang = langM[1]; curSection = null; continue }
    const secM = /^\s*"(texts|attrs)"\s*:\s*\{/.exec(ln)
    if (secM && curLang) {
      curSection = secM[1]
      seenKeys.set(`${curLang}.${curSection}`, new Set())
      continue
    }
    if (curLang && curSection) {
      const entryM = /^\s*"((?:[^"\\]|\\.)*)"\s*:\s*"((?:[^"\\]|\\.)*)"\s*,?\s*$/.exec(ln)
      if (entryM) {
        const key = JSON.parse(`"${entryM[1]}"`)
        const val = JSON.parse(`"${entryM[2]}"`)
        const bucket = seenKeys.get(`${curLang}.${curSection}`)
        if (bucket.has(key)) {
          errors.push({
            file: rel,
            line: i + 1,
            kind: 'dict-duplicate',
            message: `Duplicate key in ${curLang}.${curSection}: "${key.slice(0, 60)}"`
          })
        } else {
          bucket.add(key)
        }
        if (val.trim() === '') {
          errors.push({
            file: rel,
            line: i + 1,
            kind: 'dict-empty',
            message: `Empty value in ${curLang}.${curSection} for key "${key.slice(0, 60)}"`
          })
        }
      }
    }
  }

  // Evaluate assets/js/i18n-dict.js in an isolated VM sandbox to include all appended patches
  const sandbox = { window: {} }
  let dict = null
  try {
    vm.runInNewContext(raw, sandbox, { filename: rel, timeout: 2000 })
    dict = sandbox.window.DDB_I18N_DICT
  } catch (err) {
    errors.push({ file: rel, line: 1, kind: 'dict-parse', message: 'Failed to load DDB_I18N_DICT: ' + err.message })
    return { entries: 0, errors, warnings }
  }
  if (!dict || typeof dict !== 'object') {
    errors.push({ file: rel, line: 1, kind: 'dict-parse', message: 'DDB_I18N_DICT was not defined' })
    return { entries: 0, errors, warnings }
  }
  const langs = ['zh', 'en', 'it']
  let totalEntries = 0

  for (const section of ['texts', 'attrs']) {
    const allKeys = new Set()
    for (const lang of langs) {
      const map = dict[lang]?.[section] || {}
      for (const k of Object.keys(map)) allKeys.add(k)
    }
    totalEntries += allKeys.size
    for (const k of allKeys) {
      const vals = {}
      for (const lang of langs) {
        const map = dict[lang]?.[section] || {}
        if (!Object.hasOwn(map, k)) {
          errors.push({
            file: rel,
            line: 1,
            kind: 'dict-missing-lang',
            message: `Key missing in ${lang}.${section}: "${k.slice(0, 60)}"`
          })
        } else {
          vals[lang] = String(map[k])
        }
      }
      if (vals.zh !== undefined && vals.en !== undefined && vals.it !== undefined) {
        const pZh = extractPlaceholders(vals.zh).join('|')
        const pEn = extractPlaceholders(vals.en).join('|')
        const pIt = extractPlaceholders(vals.it).join('|')
        if (pZh !== pEn || pEn !== pIt) {
          errors.push({
            file: rel,
            line: 1,
            kind: 'dict-placeholder-mismatch',
            message: `Placeholder mismatch in ${section}["${k.slice(0, 50)}"]: zh=[${pZh}] en=[${pEn}] it=[${pIt}]`
          })
        }
      }
    }
  }

  return { entries: totalEntries, errors, warnings }
}

const tsReport = scanTsFiles()
const dictReport = scanI18nDict()
const allErrors = [...tsReport.errors, ...dictReport.errors]
const allWarnings = [...tsReport.warnings, ...dictReport.warnings]

const summary = {
  filesScanned: tsReport.filesScanned,
  trilingualCalls: tsReport.totalCalls,
  dictKeys: dictReport.entries,
  errorCount: allErrors.length,
  warningCount: allWarnings.length,
  errors: allErrors,
  warnings: allWarnings
}

if (JSON_OUT) {
  console.log(JSON.stringify(summary, null, 2))
} else {
  console.log('=== NKDB Trilingual i18n Completeness Audit ===')
  console.log(`Scanned: ${summary.filesScanned} TS files (${summary.trilingualCalls} trilingual calls) + i18n-dict.js (${summary.dictKeys} keys)`)
  console.log(`Result:  ${summary.errorCount} error(s), ${summary.warningCount} warning(s)`)
  if (allErrors.length) {
    console.log('\nErrors:')
    for (const e of allErrors.slice(0, 50)) {
      console.log(`  [ERROR] ${e.file}:${e.line} (${e.kind}) ${e.message}`)
    }
    if (allErrors.length > 50) console.log(`  ... and ${allErrors.length - 50} more error(s)`)
  }
  if (allWarnings.length) {
    console.log('\nWarnings (possible untranslated strings):')
    for (const w of allWarnings.slice(0, 40)) {
      console.log(`  [WARN]  ${w.file}:${w.line} (${w.kind}) ${w.message}`)
    }
    if (allWarnings.length > 40) console.log(`  ... and ${allWarnings.length - 40} more warning(s)`)
  }
}

if (STRICT && allErrors.length > 0) {
  process.exit(1)
}
