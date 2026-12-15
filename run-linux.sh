#!/usr/bin/env bash
# Courier War runner for Linux and macOS. On Windows, run-windows.cmd runs this same file
# through Git Bash, so both systems share one set of steps.
#
# Run it from the repository root:
#   bash run-linux.sh               start the whole game (same as: bash run-linux.sh start)
#   bash run-linux.sh check         check that MySQL, the cache, the API and the frontend answer
#   bash run-linux.sh test          run the frontend tests, the type check and build, and the backend tests
#   bash run-linux.sh screenshots   play two bot matches and refresh docs/screenshots (game must be running)
#   bash run-linux.sh stop-cache    stop the background cache server
#   bash run-linux.sh help          show this list
#
# After `chmod +x run-linux.sh` once, ./run-linux.sh works too.
set -Eeuo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
GAME="$ROOT/courier-war-game"
ENV_FILE="$GAME/.env"
FRONTEND_URL="http://127.0.0.1:5173"
API_URL="http://127.0.0.1:8000"
CACHE_URL="http://127.0.0.1:8080"
# how the user started this script, so messages name the right file (run-windows.cmd sets it)
RUNNER="${COURIER_RUNNER:-bash run-linux.sh}"

say() { printf '\n==> %s\n' "$*"; }
fail() { printf '\nERROR: %s\n' "$*" >&2; exit 1; }

usage() {
    sed -n '5,12p' "${BASH_SOURCE[0]}" | sed -e 's/^# \{0,1\}//' -e "s|bash run-linux.sh|$RUNNER|g"
}

# Creates courier-war-game/.env from the template on the first run and stores the MySQL password.
# The file is gitignored, so the password never goes into git.
env_file_ensure() {
    [[ -f "$ENV_FILE" ]] && return 0
    cp "$GAME/.env.example" "$ENV_FILE"
    say "First run: created courier-war-game/.env (local settings, never committed)."
    if [[ ! -t 0 ]]; then
        echo "Set DB_PASSWORD in courier-war-game/.env, then run this again."
        exit 1
    fi
    echo "Enter the MySQL password for user 'root'."
    echo "On Linux, if MySQL/MariaDB is not set up yet, the installer sets the account to this password."
    local password=""
    read -rsp "MySQL password (press Enter for none): " password
    echo
    if [[ "$password" == *"'"* ]]; then
        echo "That password contains a single quote, which the settings file cannot hold."
        echo "Edit DB_PASSWORD in courier-war-game/.env by hand, then run this again."
        exit 1
    fi
    local temp_file
    temp_file="$(mktemp)"
    while IFS= read -r line || [[ -n "$line" ]]; do
        if [[ "$line" == DB_PASSWORD=* ]]; then
            printf "DB_PASSWORD='%s'\n" "$password"
        else
            printf '%s\n' "$line"
        fi
    done < "$ENV_FILE" > "$temp_file"
    mv "$temp_file" "$ENV_FILE"
    echo "Saved. To change it later, edit courier-war-game/.env."
}

game_start() {
    env_file_ensure
    say "Starting Courier War: database check, cache server, PHP API and the game at $FRONTEND_URL"
    echo "Keep this window open while you play. Press Ctrl+C to stop the game."
    echo "To play, open two browser windows (one normal, one private), sign in as two players,"
    echo "pick the same difficulty and press Start Match."
    exec bash "$GAME/scripts/start-all.sh"
}

http_code_get() {
    curl -s -o /dev/null -w '%{http_code}' --max-time 3 "$@" 2>/dev/null || true
}

services_check() {
    local failed=0 code
    say "Checking services"

    code="$(http_code_get -H "X-API-Key: ${CACHE_SERVER_API_KEY:-NORMALAPIKEY12345678901234567890}" \
        "$CACHE_URL/v1/cache/get?key=cw:health:backend-ping")"
    if [[ "$code" == "200" || "$code" == "404" ]]; then echo "OK    cache server   $CACHE_URL"
    else echo "FAIL  cache server   $CACHE_URL (HTTP ${code:-none})"; failed=1; fi

    code="$(http_code_get "$API_URL/api/v1/health")"
    if [[ "$code" == "200" ]]; then echo "OK    PHP API        $API_URL/api/v1/health"
    else echo "FAIL  PHP API        $API_URL/api/v1/health (HTTP ${code:-none})"; failed=1; fi

    code="$(http_code_get "$FRONTEND_URL/")"
    if [[ "$code" == "200" ]]; then echo "OK    frontend       $FRONTEND_URL"
    else echo "FAIL  frontend       $FRONTEND_URL (HTTP ${code:-none})"; failed=1; fi

    # same settings as the backend: exit 0 ready, 2 unreachable, 3 access denied, 4 schema missing
    if (cd "$GAME" && php backend/scripts/database-setup.php check >/dev/null 2>&1); then
        echo "OK    database       MySQL reachable, tables present"
    else
        code=$?
        echo "FAIL  database       (database-setup.php check exit $code: 2 unreachable, 3 wrong password, 4 tables missing)"
        failed=1
    fi

    if (( failed )); then
        echo
        echo "Something is not running. Start the game with: $RUNNER"
        echo "Troubleshooting table: docs/run-and-check.md"
        exit 1
    fi
    echo
    echo "Everything answers. Open $FRONTEND_URL to play."
}

tests_run() {
    say "Frontend tests"
    (cd "$GAME/frontend" && npm test)
    say "Frontend type check and production build"
    (cd "$GAME/frontend" && npm run build)
    say "Backend tests (rules engine, polling, timeout)"
    (cd "$GAME" && php backend/tests/run.php)
    say "All tests passed."
}

screenshots_capture() {
    [[ "$(http_code_get "$FRONTEND_URL/")" == "200" ]] \
        || fail "The game is not running at $FRONTEND_URL. Start it first in another window: $RUNNER"
    say "Playing two bot matches in a hidden browser (about 4 minutes); images go to docs/screenshots/"
    echo "Make sure nobody else is waiting in matchmaking, or a bot may be matched with them."
    (cd "$GAME/frontend" && npm run screenshots)
}

cache_stop() {
    say "Stopping the cache server"
    bash "$ROOT/SimpleCachingServer/Project/Backend/scripts/stop.sh"
}

case "${1:-start}" in
    start) game_start ;;
    check) services_check ;;
    test) tests_run ;;
    screenshots) screenshots_capture ;;
    stop-cache) cache_stop ;;
    help|-h|--help) usage ;;
    *) usage; fail "Unknown command: $1" ;;
esac
