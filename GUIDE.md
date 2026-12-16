# Guide to the documentation

This page lists every document in the repository, what it is for, and the order to read them in. If you are new here, read the [README](README.md) first.

## Pick a reading path

| You want to… | Read, in this order |
| --- | --- |
| **See what the game is** | [README](README.md) → [screenshots](README.md#screenshots) → [game design](docs/game-design.md) |
| **Run and play it on your machine** | [RUN.md](RUN.md) (run `run-windows.cmd` or `run-linux.sh`) → [run-and-check.md](docs/run-and-check.md) if something fails → [development-and-testing.md](docs/development-and-testing.md) for details |
| **Learn the exact rules and numbers** | [game-design.md](docs/game-design.md) → [gameplay-and-map.md](docs/gameplay-and-map.md) |
| **Review the code and architecture** | [architecture.md](docs/architecture.md) → [gameplay-and-map.md](docs/gameplay-and-map.md) (rules engine, map) → [development-and-testing.md](docs/development-and-testing.md) → [known-issues-and-validation.md](docs/known-issues-and-validation.md) |
| **Change the balance** | [gameplay-and-map.md: Balance tuning](docs/gameplay-and-map.md#balance-tuning) → the config files listed below → re-run the simulator |
| **Work on the cache server** | [its README](SimpleCachingServer/Project/Backend/README.md) → [SimpleCachingServer/CLAUDE.md](SimpleCachingServer/CLAUDE.md) → [repo map](SimpleCachingServer/context/REPO_MAP.md) → [cache-server notes](docs/notes/README.md#simplecachingserver) |
| **See the new isometric city map (preview)** | [courier-war-city-map/README.md](courier-war-city-map/README.md), then open `courier-war-city-map/index.html` |
| **See how the project evolved** | [prototypes-and-history.md](docs/prototypes-and-history.md) → [learning notes](docs/notes/README.md) |

## Reference documents (current)

These describe the project as it is now. They are updated whenever the code changes.

| Document | What is in it |
| --- | --- |
| [README.md](README.md) | What the game is, screenshots, quick start, tech stack, repository layout |
| [RUN.md](RUN.md) | Which run file and command to use on Windows or Linux/macOS, first-run setup, how to play, quick fixes |
| [run-windows.cmd](run-windows.cmd), [run-linux.sh](run-linux.sh) | The run files: start the game, `check`, `test`, `screenshots`, `stop-cache`, `help` |
| [docs/game-design.md](docs/game-design.md) | Game design: goals, roles, abilities, hurdle deck, difficulty, match flow, out-of-scope ideas |
| [docs/gameplay-and-map.md](docs/gameplay-and-map.md) | Exact rules and where they live in code, match screen controls, difficulty profiles, balance simulation results, map generation |
| [docs/architecture.md](docs/architecture.md) | Folder map, request and state flow, every API route, persistence, caching and service boundaries |
| [docs/run-and-check.md](docs/run-and-check.md) | Starting everything with one command, checking each service, fixing common failures |
| [docs/development-and-testing.md](docs/development-and-testing.md) | Prerequisites, Windows and Linux startup details, gotchas, every test command, the screenshot script, verification records |
| [docs/known-issues-and-validation.md](docs/known-issues-and-validation.md) | Bugs found and fixed, open issues, limits, and scenarios not yet verified |
| [docs/prototypes-and-history.md](docs/prototypes-and-history.md) | Which folder is the real app and which are prototypes, and which older documents are historical |
| [docs/screenshots/](docs/screenshots/) | 15 screenshots of every screen, from two real two-player matches (a Courier win and a Saboteur win) |
| [CLAUDE.md](CLAUDE.md) | Short project map and verification rules for AI coding assistants (also a quick overview for people) |

## Learning notes

[docs/notes/](docs/notes/README.md) holds the working notes written while building the project: auth and CSRF, the HTTP layer, the database types, the first map plan, the startup flow, the V7 map plan and the cache server's design. The index marks each note as current, background or historical.

## Cache server (SimpleCachingServer)

| Document | What is in it |
| --- | --- |
| [Project/Backend/README.md](SimpleCachingServer/Project/Backend/README.md) | Features, API, folder structure and usage of the in-memory cache server |
| [CLAUDE.md](SimpleCachingServer/CLAUDE.md) | How to verify a change to the cache server (syntax, PHPUnit, runtime checks) |
| [context/REPO_MAP.md](SimpleCachingServer/context/REPO_MAP.md) | Which area document to open for each kind of task |
| [context/areas/](SimpleCachingServer/context/areas/) | One short page per area: runtime, routing, controllers, cache core, HTTP, auth, utilities, tests, docs index |
| [simple_caching_server_requirements.txt](SimpleCachingServer/simple_caching_server_requirements.txt) | The original requirements |

## City map preview (courier-war-city-map)

A standalone isometric city with hand-made SVG assets and a playable courier-versus-saboteur run on its own. Its maps come from the game's backend generator (five city plans), and its renderer draws the game's match screen: `npm run city-sync` in the frontend copies the scripts and assets into the app.

| Document | What is in it |
| --- | --- |
| [README.md](courier-war-city-map/README.md) | Screenshots, the three versions (branches), controls for courier and saboteur, the five maps, where the maps come from, how to change it, merge plan |
| [index.html](courier-war-city-map/index.html), [assets.html](courier-war-city-map/assets.html) | The map viewer and the asset gallery (open directly in a browser) |

## Prototype (courier-war-poc)

The standalone Phaser prototype that came before the integrated game. It is not part of the running app.

| Document | What is in it |
| --- | --- |
| [src/game/v8/README.md](courier-war-poc/courier-war-poc/src/game/v8/README.md) | The V8 hand-authored map experiment |
| [todo.md](courier-war-poc/courier-war-poc/todo.md) | The prototype's task list |
| [src/game/v7/plan.md](courier-war-poc/courier-war-poc/src/game/v7/plan.md), [working.md](courier-war-poc/courier-war-poc/src/game/v7/working.md) | V7 map plan and controls (same as the copies in the notes) |
| [src/game/v6/refactor.md](courier-war-poc/courier-war-poc/src/game/v6/refactor.md), [src/game/color.md](courier-war-poc/courier-war-poc/src/game/color.md) | V6 refactor notes and the colour palette |

## Where things live in the code

| Topic | Start here |
| --- | --- |
| All game rules | `courier-war-game/backend/service/MatchRulesEngine.php` |
| Tunable values | `courier-war-game/backend/config/DifficultyConfig.php`, `HurdleConfig.php`, `AbilityConfig.php`, `CourierMovementConfig.php`, `MatchConfig.php` |
| API routes | `courier-war-game/backend/public/index.php` |
| Map generation | `courier-war-game/backend/map/generation/`, `backend/service/MapGenerationService.php` |
| Balance simulator | `courier-war-game/backend/scripts/balance-simulate.php` |
| Bot opponent | `courier-war-game/backend/service/MatchBotEngine.php`, `MatchBotService.php`, `config/BotConfig.php` |
| Frontend entry and page wiring | `courier-war-game/frontend/src/main.ts` |
| Match screens (HUD, hotkeys, polling) | `courier-war-game/frontend/src/pages/match/match-game/MatchGamePage.ts` |
| Match map (isometric city) | `courier-war-game/frontend/src/game/city/CityMatchGameController.ts`; renderer copied from `courier-war-city-map/js/` by `npm run city-sync` |
| API contracts (frontend side) | `courier-war-game/frontend/src/common/apiType/` |
| Run files and startup scripts | `run-windows.cmd`, `run-linux.sh`, `courier-war-game/scripts/start-all.sh` |
| Screenshot script | `courier-war-game/frontend/scripts/capture-screenshots.mjs` |
