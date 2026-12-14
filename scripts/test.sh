#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
for script in background/*.js content/*.js popup/*.js utils/*.js tests/*.mjs tests/*.js; do
    node --check "$script"
done
for script in scripts/*.sh; do
    bash -n "$script"
done
node --test tests/*.test.mjs
node tests/audit.mjs --check
