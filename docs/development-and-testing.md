# Development and testing

## Prerequisites

- Node.js/npm for the Vite frontends (Node 22.12+ supports the frontend toolchain and the test runner's type stripping).
- PHP 8+ with the `mysqli` extension for the main backend; MySQL 8+ with the Courier War schema loaded for account, profile, and history features.
- Bash-compatible shell for the supplied `.sh` scripts.
- The sibling `SimpleCachingServer/Project/Backend` service for auth sessions, matchmaking, bootstrap maps, and active match state.

## Main app startup

The simplest way is the run file in the repository root: `run-windows.cmd` (double-click, or `.\run-windows.cmd`) or `bash run-linux.sh`. See [RUN.md](../RUN.md). On the first run, the runner creates `.env` (Windows opens it in Notepad; Linux asks for the password without echoing it). It then calls `start-all.sh`, and it also has `check`, `test`, `screenshots` and `stop-cache` commands. If port 8000 or 5173 (on 127.0.0.1) is taken, `start-all.sh` names the process and asks `Stop it and continue? [y/N]` before touching anything. Set `COURIER_FREE_PORTS=yes` or `=no` to answer without a prompt. `run-windows.cmd` finds Git Bash (not WSL) and runs `run-linux.sh` with it, so both systems share one set of steps.

To run the scripts directly, run them from `courier-war-game/` (or invoke them from its `scripts/` directory):

```bash
bash scripts/start-all.sh
```

This loads `courier-war-game/.env` if present, checks/starts MySQL and applies the idempotent schema, starts the cache service, writes the initial map bootstrap, starts PHP at `127.0.0.1:8000`, waits for `/api/v1/health`, then starts Vite at `127.0.0.1:5173`. See [run-and-check.md](run-and-check.md) for the step-by-step guide. The scripts assume the sibling cache server exists at `../SimpleCachingServer/Project/Backend`.

- **Windows (Git Bash):** `start-all.sh` checks the tools itself and tries to start a single MySQL/MariaDB Windows service.
- **Linux/macOS:** `start-all.sh` first runs `scripts/dependencies.sh --check`; if anything is missing it runs the interactive installer (dnf/apt-get/pacman/brew, needs sudo and a TTY), which hands off to `scripts/setup-database.sh` to start the DB service, fix the login, and apply the schema. Both scripts accept `--check` for a silent exit-code check. If the distro's Node.js is older than 20.19 (Ubuntu/Debian ship 18), it offers the official Node.js 22 LTS build from nodejs.org (SHA-256 checked, installed to `~/.local/courier-war-node`, no sudo); the start scripts put it on `PATH`. Verified on 2026-12-15 on a fresh Ubuntu 24.04 (systemd) container: tools, MariaDB 10.11, schema, cache, API and Vite all came up. macOS has not been tested.
- `backend/scripts/database-setup.php check|apply-schema` reports DB readiness (exit 0 ready, 2 unreachable, 3 access denied, 4 schema missing) using the same `DatabaseConfig` values as the backend.

Local settings: copy `courier-war-game/.env.example` to `courier-war-game/.env` (gitignored) and set `DB_PASSWORD` and any other overrides there.

Gotchas:

- The root `.gitignore` is the Visual Studio template. Its `[Dd]ebug/`, `[Rr]elease/`, `[Bb]in/` and `[Tt]est[Rr]esult*/` rules once hid source folders (`frontend/src/game/v7/debug/` went missing) and dropped files from the committed PHPUnit `vendor/`. Negations at the end of the file restore source folders. After adding a file, confirm `git status` shows it (`git check-ignore -v <path>`).
- `SimpleCachingServer/Project/Backend/vendor/` is no longer committed. The cache server itself runs without it; run `composer install` there (or its `scripts/dependencies.sh`) before running its PHPUnit suite.
- **Windows + Composer + deep folders:** Composer's zip extraction silently skips files whose full path passes about 260 characters, even with Windows long paths enabled. In this repo's location that dropped two PHPUnit files and PHPUnit failed with `assert(interface_exists(...))`. Fix: map a short drive letter and install from there, for example in PowerShell `subst W: "<repo root>"`, then `cd W:\SimpleCachingServer\Project\Backend; composer install`, then `subst W: /D`. The files land in the normal folder and tests run from the normal path.
- Vite is started on `127.0.0.1:5173` by `start-all.sh`. A second player on another machine needs `cd frontend && npx vite --host 0.0.0.0`, which proxies `/api` the same way.

To start pieces separately:

```bash
bash scripts/start-cache-server.sh
bash scripts/start-backend.sh
bash scripts/start-frontend.sh
```

Frontend-only development from `courier-war-game/frontend/`:

```bash
npm install
npm run dev
npm test
```

The Vite proxy in `vite.config.ts` routes `/api` to port 8000. Frontend build/type-check command is `npm run build` (script runs `tsc && vite build`). `npm test` runs the polling/version regression tests with Node's built-in test runner.

Schema scripts to inspect/apply manually are under `courier-war-game/backend/schema/`. Keep credentials and production secrets out of context files. Config classes include environment-variable readers; use environment variables instead of local fallbacks for any shared or deployed environment.

## Automated tests and latest verification

- Frontend regression tests: `cd courier-war-game/frontend && npm test`. They cover state-version advancement, serial polling, disposal of in-flight responses, and retry after poll errors. They also run `tests/MatchRulesGridParity.test.mjs`, which checks the TypeScript hurdle-footprint port against `tests/fixtures/rulesGridParity.json` (regenerate after changing footprint rules: `php backend/scripts/rules-grid-fixture.php` from `courier-war-game/`). Test files import `.ts` sources directly through Node's `--experimental-strip-types`.
- Main backend regression tests: `cd courier-war-game/backend && php tests/run.php`. They cover polling projection, participant roles, version/change reporting, timer expiry persistence, result retrieval, and `knownVersion` validation without MySQL or the cache server. `tests/MatchRulesEngineTest.php` (run by the same command) checks the rules engine on a small hand-made map.
- City assets: `npm run city-sync` copies the city renderer and its SVG assets from `courier-war-city-map/` into `frontend/public/city/` (the `CitySync` test fails when the copy is stale). `node scripts/city-thumbnails.mjs` remakes the home page city previews from the city preview's screenshots.
- Screenshots (`docs/screenshots/`, used by the docs; the README has none): `cd courier-war-game/frontend && npm run screenshots` with the stack running. `scripts/capture-screenshots.mjs` uses `playwright-core` (a dev dependency that downloads no browser) to drive the installed Edge or Chrome headless. It signs in two guests and captures the landing, auth, home, rules, profile page, matchmaking and loading screens. Then it plays two real matches (about 4 minutes in all), with the Courier following its route help and the Saboteur retrying placements until the server accepts them:
  - In the first match, the Saboteur stops placing hurdles once the in-match shots are taken, so the Courier delivers. That match is retried, with an idle Saboteur, if the Courier still loses.
  - In the second match, the Courier stands still until the timer runs out.

  Between matches both players press Play Again, which repeats their last request, so the Saboteur joins the Courier's new search.

  The script checks that each winner's result screen says "Victory" and the loser's says "Defeat". It saves 15 JPEGs (about 2.7 MB in all) to `docs/screenshots/` and exits non-zero on a browser error, a 404 or 5xx response, or a wrong outcome. Settings: `CW_BASE_URL`, `CW_BROWSER_CHANNEL`, `CW_DIFFICULTY`, `CW_SCREENSHOT_DIR`. The two guests join the normal matchmaking queue, so run it when nobody else is waiting for the same difficulty.
- Balance simulator: `php backend/scripts/balance-simulate.php [matchesPerDifficulty] [mapCount] [firstSeed] [measure]` from `courier-war-game/`; see [gameplay-and-map.md](gameplay-and-map.md#balance-tuning). Enable opcache JIT for speed.
- The standalone cache server has PHPUnit unit tests under `SimpleCachingServer/Project/Backend/tests/Unit/`, configured by its `phpunit.xml`. They cover that service but do not validate Courier War integration. Running the suite requires PHP's `mbstring` extension.

Verification run on 2026-12-15 (branch `cw-gameplay-complete-v1`, run files, result labels, two-outcome screenshots):
- `npm run build` and `npm test` (11/11) passed; `php backend/tests/run.php` passed 103 assertions; `bash -n run-linux.sh` passed.
- `run-linux.sh help/check` and `run-windows.cmd help/check/<unknown>` were run on Windows: help names the right file; `check` reported the cache, API, frontend and database as OK; an unknown command exits 1. The first-run `.env` password write was tested separately, including special characters.
- `start` was not run end to end, because the game was already running for play-testing. It only calls `start-all.sh`, which was verified earlier.
- `npm run screenshots` on a separate stack produced a Courier delivery win and a Saboteur timer win. The Victory/Defeat labels were correct on all four result screens, with no browser errors.
- 151 Markdown links resolve with exact letter case.

Verification run on 2026-12-15 (branch `cw-gameplay-complete-v1`, docs, screenshots and v1 polish): `npm run build` and `npm test` (11/11) passed; `php backend/tests/run.php` passed 103 assertions. `npm run screenshots` ran three times on Easy against a separate stack (cache 8090, API 8010, Vite 5180), so it could not pair with other players: all 15 screens were captured with no browser errors, 404s or 5xx responses. The bot Courier delivered once and lost to the timer twice, with 10-11 hurdles accepted per match. A link check over every Markdown file found 138 relative links and anchors, none broken and none with a wrong letter case.

Verification run on 2026-12-15 (branch `cw-gameplay-complete-v1`, match screens rewrite): `npm run build` and `npm test` (11/11) passed; `php backend/tests/run.php` passed 103 assertions; `php -l` clean on changed PHP files; `require_once` case check 605 paths, 0 mismatches; a live two-player API smoke script passed on Easy (42/42), Medium (42/42) and Hard (28/28), including the start countdown; headless two-player Playwright runs (Edge) on all difficulties completed with no browser errors. A headed run was not completed.

Verification run on 2026-10-30:

- `npm test`: 5 frontend tests passed.
- `npm run build`: TypeScript check and Vite production build passed. Vite reported the existing large JavaScript chunk warning.
- `php tests/run.php`: 34 backend polling assertions passed.
- PHP syntax check: all 141 main-backend PHP files passed `php -l`.
- Direct seeded map generation and backend HTTP map preview returned a 96 x 96 map with 32 traffic signals.
- Local Vite-to-PHP smoke check returned the frontend page, `/api/v1/health`, and the seeded map preview successfully.
- Cache-service PHPUnit tests could not start because this PHP runtime lacks `mbstring`.

Verification run on 2026-12-15 (branch `cw-gameplay-complete-v1`):

- Cache-service PHPUnit (`php vendor/bin/phpunit` in `SimpleCachingServer/Project/Backend`, PHP 8.5 with `mbstring` enabled, Composer 2.11): 101 tests, 217 assertions, all passing.
- Linux startup path on a fresh Ubuntu 24.04 container with systemd and a sudo user: `start-all.sh` installed PHP, mysqli, curl, Node.js 22 (official build), MariaDB 10.11 and frontend packages, started MariaDB, set up the login, applied the schema, then started the cache, API and Vite; the frontend, `/api/v1/health` and a guest login all worked. Three script bugs found on the way were fixed (missing `apt-get update`, interactive `tzdata` prompt, MySQL-only collation).
- Browser playthrough with two players in Microsoft Edge (Playwright): every screen renders; gameplay problems found are listed in [known-issues-and-validation.md](known-issues-and-validation.md).
- Backend gameplay rework: `php tests/run.php` passed 97 assertions; `php -l` passed on every changed file; all 599 `require_once __DIR__` paths match file-name case; `database-setup.php check` detected the two outdated columns and `apply-schema` migrated them. A live two-guest API smoke test passed on all three difficulties (details in [known-issues-and-validation.md](known-issues-and-validation.md)).

These checks do not replace a two-player browser playthrough. Auth, matchmaking, movement/hurdle/ability rules against the live cache service, MySQL persistence, and visual behavior remain unverified in this environment.

## Smoke scenarios to run when testing is requested

1. Start cache, backend, and frontend; confirm health and cache reachability. Confirm the app can connect to MySQL after the SQL schema is loaded.
2. Register a user; login; reload/refresh; check profile; logout. Repeat guest creation and guest-forget. Verify cookie, CSRF failure, invalid input, and duplicate-account paths.
3. Use two browser sessions for role/difficulty matchmaking. Check waiting, opponent assignment, cancellation/forfeit, and reconnect behavior.
4. Preview maps with a fixed seed twice and compare snapshots. Try a range of seeds and confirm map validation, reachability, start/delivery placement, signal locations, and hurdle support.
5. Load the assigned map, verify the renderer/markers/camera, and exercise zoom/pan/recenter at expected viewport sizes.
6. Exercise valid and invalid movement, adjacency, blocked tiles, red/green signal expiry, all hurdle types, placement distance/zone/tile support, energy/cooldown/active limit, and expired effects.
7. Exercise all Courier abilities and their effects/cooldowns; check delivery, lives-zero, timeout, draw offer/accept/reject/expiry, and forfeit endings.
8. Send duplicate idempotency keys and stale `knownStateVersion` actions; verify no duplicate mutation and correct conflict/reconciliation behavior.
9. Verify result retrieval. After match-completion persistence is wired, verify per-role stats, derived stats, and history for registered and guest users. Restart the cache service and document the expected loss of live in-memory state.

These are recommended scenarios, not tests that have already been run.
