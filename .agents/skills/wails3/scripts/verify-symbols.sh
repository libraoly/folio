#!/usr/bin/env bash
set -euo pipefail

SKILL_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
TMP_DIR="$(mktemp -d)"
trap 'rm -rf "$TMP_DIR"' EXIT

export CGO_ENABLED=0
export GOFLAGS="-tags=purego"

go doc -all github.com/wailsapp/wails/v3/pkg/application > "$TMP_DIR/application.txt"
go doc -all github.com/wailsapp/wails/v3/pkg/events > "$TMP_DIR/events.txt"

python3 - "$SKILL_DIR" "$TMP_DIR/application.txt" "$TMP_DIR/events.txt" <<'PY'
import glob
import os
import re
import sys

skill_dir, app_doc_path, events_doc_path = sys.argv[1:4]

def collect_declared_symbols(path: str) -> set[str]:
    declared: set[str] = set()
    in_block = False
    with open(path, "r", encoding="utf-8") as f:
        for line in f:
            stripped = line.rstrip("\n")
            m = re.match(r"^(?:type|func|const|var)\s+([A-Z][A-Za-z0-9_]*)\b", stripped)
            if m:
                declared.add(m.group(1))
            if re.match(r"^(?:const|var)\s*\($", stripped):
                in_block = True
                continue
            if in_block:
                if stripped == ")":
                    in_block = False
                    continue
                bm = re.match(r"^\s+([A-Z][A-Za-z0-9_]*)\b", stripped)
                if bm:
                    declared.add(bm.group(1))
    return declared

app_syms = collect_declared_symbols(app_doc_path)
events_syms = collect_declared_symbols(events_doc_path)

md_files = [os.path.join(skill_dir, "SKILL.md")] + sorted(
    glob.glob(os.path.join(skill_dir, "references", "*.md"))
)

used_app: set[str] = set()
used_events: set[str] = set()
for md in md_files:
    text = open(md, "r", encoding="utf-8").read()
    used_app.update(re.findall(r"\bapplication\.([A-Z][A-Za-z0-9_]*)\b", text))
    used_events.update(re.findall(r"\bevents\.([A-Z][A-Za-z0-9_]*)\b", text))

missing = []
for sym in sorted(used_app):
    if sym not in app_syms:
        missing.append(f"application.{sym}")
for sym in sorted(used_events):
    if sym not in events_syms:
        missing.append(f"events.{sym}")

print(f"Checked {len(used_app)} application.* and {len(used_events)} events.* symbols.")
if missing:
    print("Missing symbols:", file=sys.stderr)
    for item in missing:
        print(f"  - {item}", file=sys.stderr)
    sys.exit(1)
print("All referenced symbols verified.")
PY
