import json
import re
import sys
from datetime import date
from pathlib import Path

root = Path(__file__).resolve().parents[1]
src = (root / "assets/data/changelog.json").read_text(encoding="utf8").strip()
history = json.loads(src)
rows = history["releases"]
cats = history["categories"]
langs = ["en", "it", "zh"]
seen = set()
previous = None
md = ["# NKDB · Changelog", "", "GitHub Releases · UTC", ""]


def require(value, label):
    if not value:
        raise ValueError(label)


def text(value):
    require(isinstance(value, str) and value.strip(), "Missing translation")
    return value


for labels in cats.values():
    require(len(labels) == 3 and all(map(text, labels)), "Incomplete category")
for r in rows:
    v = r["version"]
    require(re.fullmatch(r"(?:0|[1-9]\d*)(?:\.(?:0|[1-9]\d*)){2}", v), v)
    key = tuple(map(int, v.split(".")))
    require(
        v not in seen and (previous is None or key < previous),
        "Duplicate or unsorted " + v,
    )
    previous = key
    seen.add(v)
    require(date.fromisoformat(r["date"]).isoformat() == r["date"], v)
    require(r["changes"] and set(r["translations"]) == {"zh", "it"}, v)
    md += [
        f"## [v{v}](https://github.com/NyxKy-N/deepDB/releases/tag/v{v}) · {r['date']}",
        "",
    ]
    for i, lang in enumerate(langs):
        local = r if not i else r["translations"][lang]
        require(len(local["changes"]) == len(r["changes"]), v + " " + lang)
        md += ["### " + lang.upper() + " · " + text(local["title"]), ""]
        for j, c in enumerate(r["changes"]):
            label = cats[c["category"]][i]
            body = text(c["text"] if not i else local["changes"][j])
            md.append(f"- **{label}** · {body}")
        md.append("")
latest = rows[0]["version"]
version = json.loads((root / "desktop/package.json").read_text(encoding="utf8"))[
    "version"
]
require(
    tuple(map(int, version.split("."))) >= tuple(map(int, latest.split("."))),
    "Build predates history",
)
require(
    json.loads((root / "desktop/package-lock.json").read_text(encoding="utf8"))[
        "version"
    ]
    == version,
    "Desktop version mismatch",
)
for file, content in [
    ("assets/data/offline-history.js", "window.NKOfflineHistory = " + src + ";\n"),
    ("CHANGELOG.md", "\n".join(md)),
    ("assets/js/version.js", f"self.DEEPDB_VERSION = '{version}';\n"),
]:
    p = root / file
    if "--write" in sys.argv:
        p.write_text(content, encoding="utf8")
    require(p.read_text(encoding="utf8") == content, "Regenerate " + file)
print(len(rows), "releases, latest", latest, "build", version)
