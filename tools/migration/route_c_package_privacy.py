"""Defensive local package check. No remote requests, credentials or matching lines in output."""
from pathlib import Path
import json
import re
import subprocess

ROOT = Path(__file__).resolve().parents[2]
BLOCK = 2 ** 20
PATTERNS = {
    'private-key': re.compile(rb'-----BEGIN (?:OPENSSH |RSA |EC |DSA |ENCRYPTED )?PRIVATE KEY-----'),
    'provider-token': re.compile(rb'(?<![A-Za-z0-9])(?:gh[pousr]_[a-zA-Z0-9]{36,}|github_pat_[a-zA-Z0-9_]{70,}|sb_secret_[a-zA-Z0-9_-]{20,}|AKIA[A-Z0-9]{16})(?![a-zA-Z0-9])'),
    'database-url': re.compile(rb'(?:postgres(?:ql)?|mysql|mongodb(?:[+]srv)?)://[^/\s:@]+:[^/\s@]{6,}@'),
}


def compare_only():
    values = set()
    config = ROOT/'device-service'/'.env.local'
    if config.is_file() and not config.is_symlink():
        for line in config.read_bytes().splitlines():
            key, _, value = line.partition(b'=')
            if not key.strip().upper().endswith(b'SECRET'):
                continue
            value = value.strip().strip(b'"').strip(b"'")
            if len(value) >= 12:
                values.add(value)
    return values


def scan(group, files, values):
    hits, count, skipped = [], 0, 0
    overlap = max([1024, *map(len, values)])
    for path in files:
        if path.is_symlink() or not path.is_file() or not path.resolve().is_relative_to(ROOT):
            skipped += 1
            continue
        rel = path.relative_to(ROOT).as_posix()
        found = set()
        if group != 'source' and (path.name.startswith('.env') or path.suffix in {'.key','.pfx','.jks','.p12'}):
            found.add('unexpected-package-file')
        with path.open('rb') as stream:
            tail = b''
            while chunk := stream.read(BLOCK):
                raw = tail + chunk
                if any(value in raw for value in values):
                    found.add('local-secret-copy')
                found.update(key for key, pattern in PATTERNS.items() if pattern.search(raw))
                tail = raw[-overlap:]
        count += 1
        if found:
            hits.append({'path':rel, 'categories':sorted(found)})
    print(json.dumps(dict(group=group, count=count, skipped=skipped, localValues=len(values), matches=hits)))
    return bool(hits)


def main():
    tracked = subprocess.check_output(['git','ls-files','--cached','--others','--exclude-standard','-z'],cwd=ROOT)
    files = [ROOT/entry.decode('utf8') for entry in tracked.split(b'\0') if entry]
    values = compare_only()
    failed = scan('source',files,values)
    for name in ('dist','dist-exam'):
        path = ROOT/'next'/name
        if not (path/'index.html').is_file():
            raise SystemExit('Missing candidate build')
        failed |= scan(name,(file for file in path.rglob('*') if file.is_file()),values)
    raise SystemExit(int(failed))


if __name__ == '__main__':
    main()
