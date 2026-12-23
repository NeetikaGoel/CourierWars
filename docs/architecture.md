# Main application architecture

This describes the implemented app under `courier-war-game/`, not every proposed structure in older plans.

## Repository map

```text
courier-war-game/
  frontend/                    TypeScript/Vite/Phaser browser app
    src/main.ts                page mounting, navigation, dependency wiring
    src/common/api/            shared fetch client and API wrappers
    src/common/apiType/        frontend request/response contracts
    src/pages/                 DOM-based landing, auth, home, match, result screens
    src/game/v7/               Phaser scene, map model, input, runtime, rendering
  backend/
    public/index.php           manual includes and API route registration
    api/v1/                    HTTP controllers
    http/                      request parsing, router, response envelope, cookies
    validation/                boundary/request validation
    service/                   auth, matchmaking, map, match, gameplay, result logic
    auth/                      JWT, CSRF, password hashing, request authentication
    database/                  mysqli connection, query, mapper, repository layers
    schema/                    SQL schema scripts
    cache/                     client for the sibling SimpleCachingServer
    config/ constants/         tunables and stable value definitions
  scripts/                     local start scripts for frontend/backend/cache
```

`main.ts` mounts one page at a time and passes API dependencies and navigation callbacks. Page modules own their markup/CSS and return cleanup functions. `MatchGamePage` owns the match HUD and polling lifecycle; `CityMatchGameController` (`frontend/src/game/city/`) draws the map with the isometric city renderer from `courier-war-city-map/` and turns arrow keys and clicks into moves and hurdle placements. The renderer scripts and SVG assets are copied into `frontend/public/city/` by `npm run city-sync` (a test fails if the copy is stale) and loaded once per page. `CityScriptLoader` shares one load of the scripts and building sprites, so the loading screen can report real progress (a sprite counter) and the match screen reuses the loaded sprites. `main.ts` keeps the last match request, so Play Again on the result screen repeats it (same mode, role, difficulty, city, bot strength and time limit). The Settings and Features panels live in `pages/shared/SettingsFeaturesPanel.ts` and use the shared info panel. Every page shares a design system in `pages/shared/ui/`: `AppTheme.css` (the royal tokens, header, buttons, panels), `StageFit.ts` (scales one 800-design-px-tall canvas, at least 1280 wide, to fill the window, so pages are laid out once and never scroll; info panels use the same scale), `Emblems.ts` (the Courier, Saboteur and any-role crests: dark enamel shields with engraved gold glyphs), `TutorialPlayer.ts` (the animated 30-second How To Play match, drawn in SVG and driven by one timeline), `AppHeader.ts` (the one header and its nav, also reused by the landing nav), `Icons.ts`, `CityPreview.ts` (a pure SVG isometric preview of each city plan, used for the home thumbnails, the matchmaking backdrop, the loading screen's assembling city and the result hero), `PlayerProgress.ts` (level, rank and streaks derived from `GET /profile`; nothing new is stored) and `ProfileDashboard.ts` (the profile page and its overlay). The landing and auth-loading pages keep their original design (the hooded Courier and Saboteur artwork, angled gaming buttons) with their own CSS. Login, register and guest share `pages/auth/AuthPortal.css`: the same artwork with PLAYER ONE / PLAYER TWO nameplates and a compact neon card with three angled tabs (accent cyan, red or gold per page); each page keeps its own template and data hooks. The artwork, tinted, is also the backdrop of the menu pages and the match screen, which use the landing palette (`AppTheme.css` tokens). For guests, `main.ts` unhides every `[data-guest-cta]` (header, profile hero, result) and routes its Login / Register buttons; the guest session is kept, and the queue, loading and disconnected headers leave it out. The profile dashboard shows medallion numbers, then one slim band per role (record, win ring, difficulty pillars, ability or hurdle counts) and one for the bot record beside the recent matches; the result screen is a versus end screen (outcome word, the two crests with the winner lit, a central scoreboard of delivery percent and hurdles around the VS badge, five medals). The header logo always opens the landing page (`appBrandHandlerSet` in `main.ts`); the waiting, loading and match pages override it to cancel the queue or confirm a forfeit first. Waiting and loading use `rolePortraitHtml` (the hooded figures cropped from the landing art) instead of the crests. Selected home choices share the pink `--cw-pick` accent. `pages/profile/ProfilePage.ts` is the profile route; `pages/shared/MatchFlowShared.css` and `LegacyHeader.css` are left over from the older match screen and no longer imported. The older Phaser scene (`PhaserMatchGameController`, `MatchGameScene`) is still in the source but no longer mounted.

## Request and state flow

1. Vite serves the browser app and proxies `/api/*` to `http://127.0.0.1:8000`.
2. `backend/public/index.php` loads controllers and registers `/api/v1` routes in the custom router.
3. Controllers check HTTP/JSON boundaries, authentication/authorization, CSRF for mutations, idempotency, and rate limits as applicable.
4. Services enforce business rules. Match rules live in the pure `MatchRulesEngine` (see [gameplay-and-map.md](gameplay-and-map.md)); action services run it through `MatchActionRunner` against a compact cached `MatchRulesGrid`, never the 4 MB map. When a match ends, `MatchHistoryService` writes one `cw_match_history` row (keyed by the live match id) and updates both players' `cw_user_stats` in a single transaction; database classes load lazily, so polling never opens a DB connection. `SimpleCachingServer` holds expiring auth session metadata, matchmaking queues, map snapshots, active match state, rate-limit and idempotency records.
5. Frontend `ApiClient.ts` sends credentialed requests, refreshes auth when appropriate, and unwraps the common response envelope. API wrappers/types are in `common/api` and `common/apiType`.
6. The frontend polls match state (configured at 500 ms by the current main flow) using a `stateVersion`. Each response is a per-role view (about 4-7 KB): it carries `serverNowMs` for clock offset, the Courier's `nextMoveAtMs` and route help, and for the Saboteur only the latest radar ping and trail instead of the live position. A waiting player's polls also act as a heartbeat; queue entries not seen for 10 s are skipped by matchmaking. Every response can refresh the HUD timer, but only a newer version is applied to Phaser; unchanged polls therefore do not reset the user's camera. Older/out-of-order state updates are ignored. Player actions are posted to the API and accepted state is applied to Phaser. Polling finalizes an expired active timer as a versioned completion so both players can reach the result screen.

Do not update only one side of an API contract. Check the controller, validator, service/response shape, API type, wrapper, and consuming page/scene together.

## Current API surface

Routes are registered in `backend/public/index.php`. The current route groups are:

- `GET /api/v1/health`
- `POST /api/v1/auth/{register,login,guest,refresh,logout}` and `POST /api/v1/auth/guest/forget`
- `GET /api/v1/profile`
- `GET /api/v1/maps/{current,preview}`
- `GET /api/v1/game/config` (public: difficulty profiles, abilities, hurdle deck, hotkeys) and `GET /api/v1/matchmaking/stats` (players waiting per role and difficulty)
- `POST /api/v1/matches` (optional `mode` online/bot/practice, `botIntensity`, `timerSeconds`, `cityPlan`; a bot or practice match starts at once with the bot in the other seat); `GET /api/v1/matches/{matchId}/{map,state,result}` (the map payload includes `rulesGrid`, the compact grid the Saboteur's hover preview uses)
- Match mutations: courier `move`/`ability`, saboteur `hurdle`, draw `offer`/`respond`, match `forfeit`, and `cancel` (waiting matches only)

Most private mutations require the authenticated session cookie, CSRF token, JSON body, and an idempotency key. The shared frontend API client adds these headers; controllers and `HttpRequestBoundary` validate them.

## Persistence and operations boundary

- SQL schemas are `create_cw_users.sql`, `create_cw_user_stats.sql`, `create_cw_match_history.sql` and `create_cw_bot_match_history.sql` (matches against the bot, kept apart so online stats only count player-versus-player games; the profile returns them as `botStats`). There is no migration framework; `backend/scripts/database-setup.php` creates missing tables and applies the small column migrations it knows about (`check` reports outdated columns, `apply-schema` fixes them). Finished matches are written through `CwMatchHistoryRepository` and the user-stats repository.
- Configure DB/cache/JWT through environment variables or the gitignored `courier-war-game/.env` file (template: `.env.example`). `backend/config/EnvironmentConfig.php` reads the environment first, then `.env`; the config classes call it. No password is stored in source. Local shell scripts set development defaults for cache/JWT; never treat those defaults as production configuration.
- `MatchRulesGridService` keeps a local file copy of each rules grid in the system temp folder (`courier-war-rules-grid/`), in front of the cache server copy. Grids are derived only from the map seed, so the copy cannot disagree; it expires with the cache TTL and is safe to delete.
- `HttpJsonResponse` gzips responses of 2 KB or more when the browser accepts gzip (the map JSON shrinks from about 4.4 MB to about 84 KB). `GET /maps/preview?seed=` responses are marked `Cache-Control: immutable` because a seed always produces the same map.
- `POST /auth/guest/forget` revokes the guest session and also deletes the guest's `cw_users` row (stats follow through `ON DELETE CASCADE`), unless the guest appears in `cw_match_history`, whose foreign keys are `ON DELETE RESTRICT`.
- The cache service is a separate sibling project started by the main scripts. It is a long-running, process-local in-memory cache, not a durable database.

For commands and limitations, read [development-and-testing.md](development-and-testing.md). For game rules and map data, read [gameplay-and-map.md](gameplay-and-map.md).
