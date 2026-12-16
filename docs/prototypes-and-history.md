# Prototypes and historical documents

## Which project to edit

- `courier-war-game/` is the integrated application: Vite/TypeScript frontend, PHP API, SQL schema, and client for the cache service. Use this for product features unless the request names another folder.
- `courier-war-poc/courier-war-poc/` is a standalone Phaser/Vite experiment with multiple generations (`src/game/v1` through `v8`). It has no backend integration or test runner. V7 contains the broad random-map/gameplay prototype; V8 is a deterministic hand-authored 96 x 96 map experiment reusing V7 renderer systems. The V8 README describes the intent.
- `courier-war-city-map/` is a standalone isometric city preview: plain browser scripts and generated SVG assets that turn five maps into a playable courier-versus-saboteur run: the courier rides tile by tile on the roads with the arrow keys (the backend's step model), city traffic keeps to the right, and the saboteur (a bot, or a second player with the mouse) plays the game's five hurdles with its energy and cooldowns, against lives and the Q/W/E abilities. Three versions live on branches: `cw-map-city-v1-autorun` (map and a self-driving courier), `cw-map-city-v2-lanes` (lane driving, fog of war) and `cw-map-city-v3-game` (this tile-based game). The maps come from `tools/PreviewCityMapBuilder.php`, which reuses the backend generator and validator but swaps in five avenue plans, a connectivity pass and opposite-corner start/delivery; `tools/export-maps.php` writes them out. The game's own generator in `courier-war-game/` is unchanged. The game does not use it yet; its README lists the merge plan.
- `SimpleCachingServer/Project/Backend/` is a separate PHP socket server exposing an authenticated JSON cache API. `courier-war-game/scripts/start-cache-server.sh` starts it from the sibling path. The Courier War backend talks to it through `backend/cache/CacheServerClient.php`.

## Prototype notes

The integrated frontend `courier-war-game/frontend/src/game/v7/` shares many V7 map/rendering ideas, but its `MatchGameScene` consumes backend map and match-state payloads. The POC's `v8/manualMap/ManualCityMap.ts` is not the official map source for the integrated app. Do not copy manual-map experiments into backend generation without comparing the current PHP payload/type contract and map versioning.

V1–V6 POC files are exploratory and may contain abandoned approaches. V7 `plan.md` is a detailed design proposal, not a current implementation checklist. POC `todo.md` and `working.md` files may refer to old working states.

## Historical project documents

Notes and plans written during development now live in [notes/](notes/README.md), each marked current, background or historical:

- `notes/planning/plan-v1.md` (was `courier-war-game/planv1.md`): continuation plan written before much of the now-present backend, frontend wiring, and scripts existed. It says many implemented systems are absent. Use only for original sequencing/intent.
- `notes/game-backend/map-generation.md` (was `backend/mapgeneration.md`): older map demo plan; use live `backend/config/MapGenerationConfig.php`, `backend/map/generation/`, and `backend/service/MapGenerationService.php` for current behavior.
- `notes/game-frontend/v7-map-plan.md` (was `frontend/src/game/v7/plan.md`): older frontend map architecture and naming plan. Useful for design intent; live tree and current imports win. `v7-controls.md` lists the prototype's 9-hurdle controls; the game now uses 5.
- `notes/game-backend/startup-flow.md` (was `scripts/flow.md`): compact startup sequence, still useful alongside the actual shell scripts.
- `notes/game-backend/auth-jwt-csrf.md`, `cache-client-files.md`, `http-layer.md`, `database-types.md`: explanatory notes for those areas; verify details against current PHP implementation.
- `notes/cache-server/`: the cache server's flow, shutdown, run and test notes. `SimpleCachingServer/Project/Backend/README.md` (cache service lifecycle and in-memory behavior) stays with the code.
- [game-design.md](game-design.md) replaced the empty root `GameDesignDocument.md`, and [run-and-check.md](run-and-check.md) was the root `RUN_AND_CHECK.md`.

Generated artifacts and dependencies such as `node_modules/`, `vendor/`, `.phpunit.cache/`, and `coverage-report/` are not project source or current design documentation.
