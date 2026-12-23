# Load testing plan (draft for review)

Status: plan only. Nothing below has been run or measured yet. Phase 1 starts after approval.

## What the code does today (read from source, 2026-12-23)

- **API:** one front controller (`backend/public/index.php`) routes every `/api/v1` call. Locally it runs on `php -S` (one process, one request at a time; `courier-war-game/scripts/`).
- **State:** sessions, the matchmaking queue, map snapshots and live match state live in `SimpleCachingServer`: one PHP process on a raw socket, serving one request at a time. Users and match history are in MySQL.
- **Cache calls:** `CacheServerClient` uses `file_get_contents` over HTTP, so each cache call opens a new TCP connection. One API request makes several cache calls.
- **Polling, the real client:**
  - the match screen polls `GET /matches/{id}/state` every 500 ms (`/game/config` publishes `polling.intervalMsByStatus`), skipping a poll if an action reply arrived within 500 ms;
  - the waiting screen polls every 1000 ms;
  - in bot matches the bot only advances on a poll or an action, because the server has no game loop.
- **Courier moves:** one `POST /matches/{id}/courier/move` per tile, sent when the server's `nextMoveAtMs` allows it (about one step every 400 ms, plus slow effects).
- **Saboteur:** a `POST /matches/{id}/saboteur/hurdle` every few seconds while it has energy.
- **Map:** `GET /matches/{id}/map` is gzip-compressed when the request sends `Accept-Encoding: gzip`.
- **Write requests:**
  - the `cw_csrf_token` cookie value must be echoed in `X-CSRF-Token`;
  - an `Idempotency-Key` header is required;
  - guests sign in with `POST /auth/guest`.

## Where the brief differs from the code

- **Moves are not batched.** The client sends one move per step. The k6 Courier will do the same: a BFS route on the rules grid from the map payload, one POST per tile, timed by `nextMoveAtMs`.
- **Poll interval.** It comes from `/game/config` (500 ms active, 1000 ms waiting), not a constant. The k6 script will read it from there.
- **Runtime.** The local runtime is `php -S`, not PHP-FPM. The Docker stack will add nginx + PHP-FPM + opcache; local `run-*` files stay as they are.

## Phases

1. **Docker stack** (`docker compose up --build`):
   - services: nginx, PHP-FPM 8.x with opcache, MySQL 8 (the schemas in `backend/schema/`), and the cache server with map bootstrap;
   - `.env.example` entries, a health check, and `docs/run-with-docker.md`;
   - `run-windows.cmd` and `run-linux.sh` keep working unchanged.
2. **k6 scenarios** under `loadtest/`:
   - one match = two virtual users (guest login, CSRF, idempotency keys, gzip map, real poll interval, BFS Courier, Saboteur hurdles);
   - scenarios: smoke, step (10 → 25 → 50 → 100 → 200 → 400 concurrent players, 3 min each), soak (30 min) and spike;
   - thresholds: poll p95 < 200 ms, move p95 < 250 ms, errors < 1%;
   - collected per run: `docker stats`, cache-call latency and the MySQL slow log, saved to `loadtest/results/<date>-<scenario>/`.
3. **Find capacity and fix the three biggest bottlenecks.**
   - Each fix gets before and after numbers from the same scenario. No change to rules, balance or the API contract.
   - Suspects to measure first (unproven):
     - the single-process cache server;
     - a new TCP connection per cache call;
     - the number of cache calls per poll;
     - bot replay work on each poll.
4. **Write-up:**
   - `docs/load-testing.md` and a README "Performance" section;
   - resume bullets that use only measured numbers.
   - Results will state the machine: Docker Desktop on Windows (WSL2, 12 CPUs, 7.9 GB for Docker). These are not production numbers.
5. **CI:**
   - GitHub Actions for `npm run build`, `npm test`, `php -l` and `php backend/tests/run.php`;
   - a manually triggered k6 smoke workflow against the compose stack.
6. **WebSockets (proposed, separate branch, needs your approval):**
   - Replace the 500 ms poll with a server push of the same state payload, keeping polling as a fallback.
   - This changes the API (a new upgrade endpoint and auth handshake), which the brief says to ask about first.
   - It also needs a server-side tick: today the bot and the match timer move only when someone polls, so with push nothing would advance them.
   - Proposed shape: a small WebSocket gateway behind nginx that publishes on every state-version bump, plus a timer that advances bot matches and timeouts.
   - Do it after Phase 3, so polling and push can be compared on the same k6 scenarios.

## Branch and rules

- Branch `perf/load-testing`, from `cw-match-feedback`. Nothing merges to `main` without approval.
- Tests pass after every change. No invented numbers; anything unmeasured is marked as unmeasured.

## Needs a decision before Phase 1

1. Docker is installed and running; k6 is not. May I pull the Docker images (nginx, php-fpm, mysql:8, grafana/k6)? k6 would run from its official image, so nothing is installed on Windows.
2. Are the thresholds above right (poll p95 < 200 ms, move p95 < 250 ms, errors < 1%)?
3. WebSockets: a separate `perf/websockets` branch after Phase 3, with a Node gateway (simple and well proven) or a PHP one (one language, but it needs Swoole or ReactPHP)?
