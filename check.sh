#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
node --test tests/*.test.js
log=$(mktemp)
python3 -u -m http.server 0 >"$log" 2>&1 &
server=$!
trap 'kill $server; rm -f "$log"' EXIT
port=""
for _ in $(seq 50); do
  port=$(sed -n 's/.*port \([0-9]*\).*/\1/p' "$log" | head -n 1)
  [ -n "$port" ] && break
  sleep 0.1
done
[ -n "$port" ] || { echo "http server did not start" >&2; cat "$log" >&2; exit 1; }
env -u TMPDIR node tests/browser.mjs "http://localhost:$port/" "${SEEDS:-1,2,3}"
