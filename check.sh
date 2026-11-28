#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
node --test tests/*.test.js
port=$((8200 + RANDOM % 500))
python3 -m http.server "$port" >/dev/null 2>&1 &
server=$!
trap 'kill $server' EXIT
sleep 1
env -u TMPDIR node tests/browser.mjs "http://localhost:$port/" "${SEEDS:-1,2,3}"
