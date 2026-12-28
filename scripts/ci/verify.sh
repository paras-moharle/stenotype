#!/usr/bin/env bash
set -euo pipefail

mode=${1:-mandatory}
case "$mode" in mandatory|extended) ;; *) exit 2 ;; esac
: "${RUNNER_TEMP:?Set RUNNER_TEMP to a scratch directory}"
if [[ "${STENO_DISPOSABLE_DB:-}" != YES ]]; then
  echo "CI requires an explicitly disposable database."
  exit 2
fi
# Reject external targets before any fixture creation or migration.
node -e '
  const runtime = new URL(process.env.DATABASE_URL)
  const integration = new URL(process.env.STENO_INTEGRATION_DATABASE_URL)
  if (![runtime, integration].every(url => ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)) ||
      runtime.host !== integration.host || runtime.pathname !== integration.pathname) process.exit(1)
'

port=${STENO_CI_PORT:-3000}
capacity_port=${STENO_CI_CAPACITY_PORT:-3001}
export SMOKE_BASE_URL="http://localhost:$port" STENO_E2E_URL="http://localhost:$port"
export BETTER_AUTH_URL="$SMOKE_BASE_URL"
export CHROME_BIN="${CHROME_BIN:-$(command -v google-chrome || command -v chromium)}"
if [[ "$mode" == mandatory ]]; then
  pnpm exec prisma validate
  pnpm exec prisma db execute --file prisma/migrations/20261120150000_init/migration.sql
  pnpm exec prisma migrate resolve --applied 20261120150000_init
  pnpm exec prisma db execute --file scripts/db/legacy-fixture.sql
  node --import tsx scripts/db/check-legacy-read.ts
  export STENO_EXPECT_LEGACY_FIXTURE=YES
  pnpm typecheck
  pnpm lint
  # Integration suites run under the dedicated fixture and zero-skip gates.
  shopt -s globstar nullglob
  offline=()
  for suite in tests/**/*.test.mjs; do
    case "$suite" in
      tests/db-integration.test.mjs|tests/auth-http.test.mjs|tests/db-capacity-http.test.mjs|tests/typing-ui-browser.test.mjs) continue ;;
    esac
    offline+=("$suite")
  done
  (( ${#offline[@]} > 0 ))
  env -u STENO_E2E_URL -u SMOKE_BASE_URL -u STENO_INTEGRATION_DATABASE_URL -u STENO_CAPACITY_TEST_URL node --import tsx --test "${offline[@]}"
fi
pnpm exec prisma migrate deploy
if [[ "$mode" == mandatory ]]; then pnpm db:check-sync; fi
# Frozen installation has already run postinstall, including Prisma generation.
pnpm exec next build
node -e '
  const assert = require("node:assert/strict")
  const fs = require("node:fs")
  const dir = process.env.STENO_CI_DIST_DIR || ".next"
  const { routes } = JSON.parse(fs.readFileSync(dir + "/prerender-manifest.json", "utf8"))
  assert.equal(routes["/"]?.initialRevalidateSeconds, 3600)
  for (const path of ["/about", "/typing"]) assert.equal(routes[path]?.initialRevalidateSeconds, false)
'
pnpm db:seed

server_pid=
stop_server() {
  if [[ -n "$server_pid" ]]; then
    kill "$server_pid" 2>/dev/null || true
    wait "$server_pid" 2>/dev/null || true
    server_pid=
  fi
}
trap stop_server EXIT
start_server() {
  local port=$1
  shift
  if curl --max-time 2 -sS -o /dev/null "http://127.0.0.1:$port/"; then
    echo "CI port $port is already in use."
    return 1
  fi
  env BETTER_AUTH_URL="http://localhost:$port" "$@" node node_modules/next/dist/bin/next start -H 127.0.0.1 -p "$port" > "$RUNNER_TEMP/stenotype-$port.log" 2>&1 &
  server_pid=$!
  for attempt in $(seq 1 60); do
    if curl -fsS "http://localhost:$port/" >/dev/null 2>&1; then return; fi
    if ! kill -0 "$server_pid" 2>/dev/null; then break; fi
    sleep 1
  done
  echo "Server failed to start on port $port. Inspect the private runner log locally." >&2
  return 1
}
run_required() {
  local report="$RUNNER_TEMP/$1.tap" expected=$2
  shift 2
  node --import tsx --test --test-reporter=tap "$@" | tee "$report"
  grep -qx "# tests $expected" "$report"
  grep -qx "# pass $expected" "$report"
  grep -qx '# skipped 0' "$report"
}

if [[ "$mode" == extended ]]; then
  start_server "$port"
  STENO_SLOW_BROWSER=1 run_required browser-extended 11 tests/typing-ui-browser.test.mjs
  exit
fi

run_required database 6 tests/db-integration.test.mjs
start_server "$port"
run_required authentication 4 tests/auth-http.test.mjs
# A new app process resets the process-local login quota between distinct suites.
stop_server
start_server "$port"
smoke='^(authenticated catalog actions load|a ready passage captures|60-second reference stays|admin filters and action popovers)'
run_required browser-smoke 4 --test-name-pattern "$smoke" tests/typing-ui-browser.test.mjs
stop_server
start_server "$capacity_port" DB_PROJECT_USAGE_PERCENT=80
STENO_CAPACITY_TEST_URL="http://localhost:$capacity_port" run_required capacity 1 tests/db-capacity-http.test.mjs
