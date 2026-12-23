# Courier War project context

Read this file first when resuming work. It is the short project map; open the linked `docs/` files only when the task needs that detail. Treat current source and configuration as the implementation truth. Older plans often describe an earlier phase.

## Project summary

Courier War is a browser game for two players: the Courier navigates an isometric city and delivers a package; the Saboteur places obstacles and delays the delivery. The main application lives in `courier-war-game/`. Its frontend and PHP API are connected and include account/guest flows, profile and stats, role/difficulty matchmaking, generated maps, match polling and actions, draw/forfeit, bot opponents (Vs Bot and Practice, server-side bots in `MatchBotEngine`/`MatchBotService`), and result screens. Gameplay state is intended to be backend authoritative; the match screen draws the map with the isometric city renderer from `courier-war-city-map/` (copied in by `npm run city-sync`) and submits player actions.

The repository also contains a separate Phaser prototype (`courier-war-poc/`), a standalone PHP in-memory cache server (`SimpleCachingServer/`) and an isometric city map preview with its own SVG assets (`courier-war-city-map/`, see its README). They are not the main app. See [docs/prototypes-and-history.md](docs/prototypes-and-history.md) before changing any of them.

## Stack

- Frontend: TypeScript 6, Vite 8, Phaser 4, HTML templates imported as raw strings, and page-scoped CSS. No frontend framework or router package. All pages share the theme (royal Cinzel/Outfit fonts on the neon palette of the landing page: black-teal, cyan Courier, red Saboteur, gold), fitted stage (`StageFit.ts`: one 800-design-px-tall canvas scaled to the window, so pages never scroll), header, role crests, city preview and profile dashboard in `frontend/src/pages/shared/ui/`, over the player's own landing artwork (`public/assets/landing/landing-characters-bg.png`). The landing and auth-loading pages keep their original cyber design and CSS; login, register and guest share one game-launcher portal (`pages/auth/AuthPortal.css`). Guests see Login / Register on the menu pages (`guestCtaHtml` in `AppHeader.ts`). The header logo always returns to the landing page (`appBrandHandlerSet`; queue, loading and match pages cancel or confirm a forfeit first).
- Main backend: plain PHP 8+, custom HTTP request/router/controller/service layers, manual `require_once` loading, mysqli/MySQL persistence, and the separate cache server for sessions and live match state.
- Database: MySQL 8+; schemas are SQL files under `courier-war-game/backend/schema/`. Local passwords/secrets go in the gitignored `courier-war-game/.env` (template `.env.example`), never in source.
- Local orchestration: root run files `run-windows.cmd` (finds Git Bash, runs the next file) and `run-linux.sh` (`start`/`check`/`test`/`screenshots`/`stop-cache`; see [RUN.md](RUN.md)) wrap the Bash scripts under `courier-war-game/scripts/`; frontend `/api` requests are proxied to PHP at `127.0.0.1:8000` by Vite.
- The main frontend package defines `dev`, `build`, `test`, `preview` and `screenshots`; `npm test` uses Node's built-in test runner, and `npm run screenshots` plays a real headless match (`playwright-core` + installed Edge/Chrome) to refresh `docs/screenshots/`.

## Important boundaries

- Work in `courier-war-game/` for the product unless the task explicitly names the prototype or cache service.
- The backend generates and validates official maps and owns match state/rules. The frontend V7 map generation and gameplay rules are useful for prototype/debug and hover prediction; do not make them authoritative for a match.
- Keep API payloads aligned between PHP response builders and `frontend/src/common/apiType/`. Mutating authenticated requests use the shared API client for cookies, CSRF, and idempotency headers.
- Check `git status` before edits and preserve existing local changes. Do not assume an older plan is more current than code.
- The main app has polling/timeout regression tests and a rules-engine test (`backend/tests/run.php`); match rules live in `MatchRulesEngine` and tunables are published by `GET /game/config`. Auth, matchmaking, persistence and visual gameplay coverage remains incomplete. The cache service has its own PHPUnit suite. Record unverified behavior as unverified; do not imply it passed.

## Verify every change

Every change (code, config, scripts, docs, Claude config) ends with a verification step before it is reported as done. Re-check each requirement in the request, run the checks that fit, and report what ran, what passed, and what was skipped and why. Never claim an unrun check passed.

| Changed | Minimum checks |
|---|---|
| Backend PHP (`courier-war-game/backend/`) | `php -l` on each changed file; every `require_once` path must match the file's exact case (Linux is case-sensitive); `php backend/tests/run.php`. With the stack running, `curl -s 127.0.0.1:8000/api/v1/health` and the affected endpoints. |
| Frontend (`courier-war-game/frontend/`) | `npm run build` (runs `tsc`) and `npm test`. For UI or gameplay changes, run the app and exercise the change; `npm run screenshots` drives a full two-player match (run it when nobody else is queued; it refreshes `docs/screenshots/`, which the README no longer embeds). |
| Scripts (`*.sh`, `run-windows.cmd`) | `bash -n <script>`, then run the flow it belongs to. Keep `.cmd` files CRLF and `.sh` files LF (`.gitattributes`). |
| New or moved files | `git status` shows them. The root `.gitignore` is the Visual Studio template and can hide files silently: `git check-ignore -v <path>`. |
| SimpleCachingServer | See [SimpleCachingServer/CLAUDE.md](SimpleCachingServer/CLAUDE.md). |

## Code style and naming

- Follow nearby code. TypeScript files/classes/types use `PascalCase`; functions, variables, and config objects use `camelCase`; folders are generally lowercase or `lowerCamelCase`. Use explicit types and type-only imports where appropriate. Existing TS uses double quotes and two-space indentation.
- PHP classes and filenames use `PascalCase`; methods and variables use `camelCase`; class constants use `UPPER_SNAKE_CASE`. Keep `declare(strict_types=1);`, typed parameters/returns, and four-space indentation in PHP files. Existing PHP uses single-quoted strings where practical.
- Keep responsibilities in their existing layers: API wrappers/controllers validate boundaries; services hold business rules; config/constants hold tunable values; map generation, runtime state, input, and rendering remain separate.
- There is no configured formatter or linter. Do not reformat large files without a task-specific reason.

## Current gaps to keep in view

- Automated coverage is the rules engine, bot, polling/timeout and hover-footprint parity tests, plus the screenshot script as a single end-to-end match. Auth, matchmaking, persistence and many edge cases have no automated tests; see [docs/known-issues-and-validation.md](docs/known-issues-and-validation.md).
- Settings (night, traffic, reduced motion) and Features are info panels in `frontend/src/pages/shared/SettingsFeaturesPanel.ts`; there is no sound or key remapping. The repo has no production deployment guide; local startup defaults are for development only.
- The cache service stores values in process memory. Restarting it loses sessions, waiting queues, bootstrap maps, and active match state.
- Working notes and old plans live in `docs/notes/` (index marks which are historical) and can conflict with the shipped code.

## Context index

- [GUIDE.md](GUIDE.md): every document, what it is for, and reading order. [README.md](README.md) is the public overview with screenshots.
- [docs/game-design.md](docs/game-design.md): design goals, roles, deck, difficulty and match flow (player-facing view of the rules).
- [docs/run-and-check.md](docs/run-and-check.md): one-command start and per-service checks.
- [docs/architecture.md](docs/architecture.md): app layout, request flow, API surface, persistence, and service boundaries.
- [docs/gameplay-and-map.md](docs/gameplay-and-map.md): current roles/rules, map pipeline, payload, and where tuning values live.
- [docs/development-and-testing.md](docs/development-and-testing.md): local prerequisites, start commands, config, and existing checks.
- [docs/known-issues-and-validation.md](docs/known-issues-and-validation.md): confirmed gaps, next TODOs, and unfinished scenarios.
- [docs/prototypes-and-history.md](docs/prototypes-and-history.md): V7/V8 POC, standalone cache service, and which old documents are historical.
- [docs/notes/README.md](docs/notes/README.md): the author's learning notes (auth, HTTP, DB, map plan, cache server), moved out of the source folders.
- [SimpleCachingServer/context/REPO_MAP.md](SimpleCachingServer/context/REPO_MAP.md): cache-server internals (endpoints, TTLs, API keys, start/stop scripts). A Claude Code hook in `.claude/` loads it automatically for cache-server prompts.

When the implementation changes, update the relevant context file in the same task. Keep this file concise and link to details rather than copying them here.
