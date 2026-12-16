#!/usr/bin/env bash
set -euo pipefail

EXPECTED_GO_VERSION="v3.1.0"
EXPECTED_NPM_VERSION="3.1.0"
EXPECTED_CLI_VERSION="v3.1.0"

mismatch=0

go_ver=$(go list -m -f '{{.Version}}' github.com/wailsapp/wails/v3)
mod_dir=$(go list -m -f '{{.Dir}}' github.com/wailsapp/wails/v3)
echo "go.mod wails/v3: $go_ver (expected $EXPECTED_GO_VERSION)"
if [[ "$go_ver" != "$EXPECTED_GO_VERSION" ]]; then
  echo "MISMATCH: go.mod wails/v3 is $go_ver, skill pins $EXPECTED_GO_VERSION" >&2
  mismatch=1
fi

rt_pkg="frontend/node_modules/@wailsio/runtime/package.json"
if [[ -f "$rt_pkg" ]]; then
  npm_ver=$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))["version"])' "$rt_pkg")
  echo "@wailsio/runtime: $npm_ver (expected $EXPECTED_NPM_VERSION)"
  if [[ "$npm_ver" != "$EXPECTED_NPM_VERSION" ]]; then
    echo "MISMATCH: @wailsio/runtime is $npm_ver, skill pins $EXPECTED_NPM_VERSION" >&2
    mismatch=1
  fi
else
  echo "@wailsio/runtime: skipped ($rt_pkg not found)"
fi

if command -v wails3 >/dev/null 2>&1; then
  cli_ver=$(wails3 version 2>&1 | tr -d '\r' | awk 'NF {print $1; exit}')
  echo "wails3 CLI: $cli_ver (expected $EXPECTED_CLI_VERSION)"
  if [[ "$cli_ver" != "$EXPECTED_CLI_VERSION" ]]; then
    echo "MISMATCH: wails3 CLI is $cli_ver, skill pins $EXPECTED_CLI_VERSION" >&2
    mismatch=1
  fi
else
  echo "wails3 CLI: skipped (wails3 not in PATH)"
fi

echo "Module dir: $mod_dir"
echo "go doc prefix: CGO_ENABLED=0 GOFLAGS=-tags=purego go doc"

exit "$mismatch"
