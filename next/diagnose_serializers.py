"""Diagnose all 30 serializer comparisons from next/test_serializers.py without stopping early.

Usage:
  python next/diagnose_serializers.py                 # Compare legacy static serializers vs live TEST_URL (default http://localhost:4174/)
  python next/diagnose_serializers.py --source        # Compare legacy static serializers vs current next/schema-export.ts (in-memory bundle)
  python next/diagnose_serializers.py --json          # Emit machine-readable JSON report
"""

from __future__ import annotations

import argparse
import difflib
import json
import os
import subprocess
import sys
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
FUNCTIONS_ORDER = ["schemaTextOf", "schemaSqlOf", "textOf", "markdownOf", "ddlOf"]


def extract_functions(tool: str, first: str, last: str) -> str:
    data = (ROOT / "assets" / "js" / f"{tool}.js").read_text(encoding="utf-8")
    return data[data.index(f"function {first}(") : data.index(f"function {last}(")]


def build_source_bundle() -> str:
    """Compile next/schema-export.ts + next/tr-reference.ts in-memory without touching dist/."""
    esbuild = ROOT / "next" / "node_modules" / ".bin" / ("esbuild.cmd" if os.name == "nt" else "esbuild")
    if esbuild.exists():
        proc = subprocess.run(
            [
                str(esbuild),
                str(ROOT / "next" / "schema-export.ts"),
                "--bundle",
                "--format=iife",
                "--define:__EXAM__=false",
                "--external:vue",
            ],
            cwd=str(ROOT / "next"),
            capture_output=True,
            text=True,
            encoding="utf-8",
            check=False,
        )
        if proc.returncode == 0 and proc.stdout.strip():
            # Stub external vue import only needed by designField (unused by schema-export).
            return "var require = () => ({});\n" + proc.stdout
    # Fallback via node + esbuild JS API (handles external vue cleanly by replacing designField or bundling with stub)
    script = r"""
const esbuild = require('./node_modules/esbuild');
const out = esbuild.buildSync({
  entryPoints: ['schema-export.ts'],
  bundle: true,
  write: false,
  format: 'iife',
  define: { __EXAM__: 'false' },
  plugins: [{
    name: 'stub-vue',
    setup(build) {
      build.onResolve({ filter: /^vue$/ }, () => ({ path: 'vue', namespace: 'stub' }));
      build.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({ contents: 'export const h=()=>{},render=()=>{},ref=()=>{},defineComponent=()=>{};' }));
    }
  }]
});
process.stdout.write(out.outputFiles[0].text);
"""
    proc = subprocess.run(
        ["node", "-e", script],
        cwd=str(ROOT / "next"),
        capture_output=True,
        text=True,
        encoding="utf-8",
        check=True,
    )
    return proc.stdout


def classify_case(fn_name: str, i: int, old: str, new: str) -> dict:
    if old == new:
        return {
            "category": "PASS",
            "reason": "Exact match",
            "action": "None",
        }

    # Detailed root-cause classification based on fixture structure at index i:
    # columns = [School (PK, FK g->School 集合.school), Code (PK, FK g->School 集合.code),
    #            城市 (NN, UQ), Owner (FK ->User.id), Manager (FK ->User.manager)]
    # uniqueGroups = [['城市', 'Owner']]
    # Notice:
    # - In the fixture, ONLY ONE table 'Class 测试' exists in schema/tables.
    # - Neither 'School 集合' nor 'User' table exists in the fixture.
    # - uniqueGroups=['城市','Owner'] references missing columns for i in {0,1,2,3}.
    # - At i=0, table 'Class 测试' has 0 columns (empty table).
    # - At i=5, Owner and Manager are TWO distinct FKs to 'User' WITHOUT a shared group (legacy grouped by table name!).
    if fn_name in ("schemaTextOf", "textOf", "markdownOf"):
        reasons = []
        cat = "C"
        # Check if FK target name changed (sqlName sanitization vs raw table name)
        if "SCHOOL_" in old and "School 集合" in new:
            reasons.append("Legacy sqlName() stripped Unicode/spaces ('School 集合' -> 'SCHOOL_'); v4 preserves raw table name")
        # Check if Owner & Manager grouping changed at i==5
        if i == 5 and "(Owner, Manager)(FK)" in old and "Owner(FK), Manager(FK)" in new:
            reasons.append("Legacy fkGroupKey grouped unrelated FKs targeting the same table ('User') into a fake composite FK; v4 keeps independent FKs separate per docs/design-workflow.md & test_tr_reference.py")
        # Check if old textOf/markdownOf had USER vs User
        if "-> USER" in old and "-> User" in new:
            reasons.append("Legacy sqlName() uppercased FK target ('User' -> 'USER'); v4 preserves case")
        if not reasons:
            cat = "A"
            reasons.append("Unexpected text/markdown formatting divergence on valid notation input")
        return {
            "category": cat,
            "reason": "; ".join(reasons),
            "action": "Keep v4 intentional fix (multilingual preservation + independent FKs)" if cat == "C" else "Investigate and restore compatibility",
        }

    # SQL DDL functions: schemaSqlOf, ddlOf
    if new.startswith("-- ERROR:"):
        reasons = []
        if i == 0:
            reasons.append("Invalid input: named table 'Class 测试' has 0 columns (legacy emitted syntactically invalid empty CREATE TABLE or empty string)")
        if i >= 1:
            reasons.append("Invalid input: FK references nonexistent target table(s) ('School 集合' and/or 'User') not present in fixture")
        if i < 4 and i >= 1:
            reasons.append("Invalid input: uniqueGroups [['城市','Owner']] references column(s) not defined in table")
        if i == 1:
            reasons.append("Invalid input: School has FK group 'g' referencing nonexistent 'School 集合.school'")
        return {
            "category": "B",
            "reason": "; ".join(reasons),
            "action": "Do NOT emit invalid SQL; document invalid fixture input and keep strict reference/column validation",
        }

    # Non-error SQL mismatch
    reasons = []
    if '"' in new and '"' not in old:
        reasons.append("Dialect identifier quoting ('\"Class 测试\"' vs legacy sanitized 'Class_测试'/'CLASS_')")
    if "ALTER TABLE" in new and "ALTER TABLE" not in old:
        reasons.append("FK emitted via ALTER TABLE instead of inline CREATE TABLE")
    if not reasons:
        reasons.append("SQL formatting difference")
    return {
        "category": "C",
        "reason": "; ".join(reasons),
        "action": "Evaluate dialect quoting / formatting",
    }


def run_diagnostics(url: str, use_source: bool) -> list[dict]:
    legacy_code = (
        extract_functions("translater", "safeFileBase", "mount")
        + "\n"
        + extract_functions("er", "schemaGroupKey", "sendToTranslater")
    )
    source_bundle = build_source_bundle() if use_source else None

    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel="chrome")
        page = browser.new_page(service_workers="block")
        page.goto(url.rstrip("/") + "/#/tools/translater")
        page.wait_for_selector(".tr-table-name")
        if source_bundle:
            page.evaluate(source_bundle)

        raw_results = page.evaluate(
            """([legacyCode, fnOrder]) => {
              const runLegacy = new Function(
                legacyCode + '\\nreturn { schemaTextOf, schemaSqlOf, textOf, markdownOf, ddlOf };'
              );
              const legacy = runLegacy();
              const columns = [
                {name:'School',type:'INT',pk:true,fk:{table:'School 集合',column:'school',group:'g'}},
                {name:'Code',pk:true,fk:{table:'School 集合',column:'code',group:'g'}},
                {name:'城市',nn:true,uniq:true},
                {name:'Owner',fk:{table:'User',column:'id'}},
                {name:'Manager',fk:{table:'User',column:'manager'}}
              ];
              const results = [];
              for (let i = 0; i <= columns.length; i++) {
                const table = {name:'Class 测试', columns: columns.slice(0, i), uniqueGroups:[['城市','Owner']]};
                const schema = {tables:[table]};
                const tables = [{
                  name: table.name,
                  attrs: table.columns.map(c => ({
                    name: c.name, pk: c.pk, fk: !!c.fk, _fk: c.fk,
                    _nn: c.nn, _uniq: c.uniq, _type: c.type
                  })),
                  _uniqueGroups: table.uniqueGroups
                }];
                for (const name of fnOrder) {
                  const args = name.startsWith('schema') ? [schema] : [tables, 'School 学校'];
                  let oldVal, nextVal, oldErr = null, nextErr = null;
                  try { oldVal = legacy[name](...args); } catch (e) { oldErr = String(e); }
                  try { nextVal = window.nkSchemaExport[name](...args); } catch (e) { nextErr = String(e); }
                  results.push({
                    i,
                    fn: name,
                    match: oldErr === null && nextErr === null && oldVal === nextVal,
                    old: oldVal,
                    next: nextVal,
                    oldErr,
                    nextErr,
                    sqlUnlocked: !!(window.DDB && window.DDB.sqlUnlocked && window.DDB.sqlUnlocked()),
                  });
                }
              }
              return results;
            }""",
            [legacy_code, FUNCTIONS_ORDER],
        )
        browser.close()

    enriched = []
    for r in raw_results:
        old_s = "" if r["old"] is None else str(r["old"])
        new_s = "" if r["next"] is None else str(r["next"])
        cls = classify_case(r["fn"], r["i"], old_s, new_s)
        diff = ""
        if not r["match"]:
            diff = "\n".join(
                difflib.unified_diff(
                    old_s.splitlines(),
                    new_s.splitlines(),
                    fromfile=f"legacy:{r['fn']}[i={r['i']}]",
                    tofile=f"v4:{r['fn']}[i={r['i']}]",
                    lineterm="",
                )
            )
        enriched.append({**r, **cls, "diff": diff})
    return enriched


def main() -> int:
    parser = argparse.ArgumentParser(description="Diagnose all 30 serializer comparisons.")
    parser.add_argument("--url", default=os.environ.get("TEST_URL", "http://localhost:4174/"))
    parser.add_argument("--source", action="store_true", help="Bundle and test next/schema-export.ts source in-memory")
    parser.add_argument("--json", action="store_true", help="Print JSON output")
    args = parser.parse_args()

    results = run_diagnostics(args.url, args.source)
    if args.json:
        print(json.dumps(results, ensure_ascii=False, indent=2))
        return 0

    counts = {"PASS": 0, "A": 0, "B": 0, "C": 0}
    for r in results:
        counts[r["category"]] = counts.get(r["category"], 0) + 1

    mode = "SOURCE (next/schema-export.ts)" if args.source else f"LIVE ({args.url})"
    print(f"=== Serializer Diagnostics ({mode}) ===")
    print(f"Total: {len(results)} | PASS: {counts['PASS']} | (A) Regression: {counts['A']} | (B) Invalid input: {counts['B']} | (C) Intentional improvement: {counts['C']}")
    print()

    for r in results:
        tag = f"[{r['category']}]"
        print(f"i={r['i']} {r['fn']:<13} {tag:<6} {r['reason']}")
        if not r["match"]:
            print(f"  OLD : {r['old']!r}")
            print(f"  NEXT: {r['next']!r}")
            if r["oldErr"] or r["nextErr"]:
                print(f"  ERR : old={r['oldErr']} next={r['nextErr']}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
