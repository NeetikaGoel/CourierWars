# Known gaps, TODOs, and unverified scenarios

This list separates observed repo gaps from suggested checks. It is a context snapshot; update it when the implementation or verification status changes.

## Fixed and verified in this task

- Repeated same-version match polls used to reapply the same backend snapshot to Phaser every 500 ms. Since the scene force-focused the camera during state application, this repeatedly reset manual pan and zoom. The page now keeps timer/HUD refreshes but applies game state only when `stateVersion` advances; the scene also ignores repeated versions and only follows the camera when the Courier tile changes.
- Active match polling previously returned a zero timer without ending the match, so neither client received a terminal state to open the result screen. Polling now stores a completed timeout state, assigns the Saboteur as winner, and increments the state version. The result service then returns the timeout result.
- Added focused frontend and backend tests for polling/version handling and timeout/result progression. See [development-and-testing.md](development-and-testing.md) for exact commands and outcomes.

## Found in the 2026-12-15 two-player browser playthrough

Fixed in the backend on branch `cw-gameplay-complete-v1` (verified by `backend/tests/run.php` and a live two-player API smoke test on all three difficulties):

- Moves, hurdles and abilities no longer require the latest `knownStateVersion`; the server checks the Courier's position and pacing instead.
- Movement is paced by the server (`nextMoveAtMs`); slow hurdles and Speed Boost change step time. Timers were re-tuned by simulation (see [gameplay-and-map.md](gameplay-and-map.md#balance-tuning)).
- Actions use a ~74 KB cached rules grid instead of reloading the 4 MB map.
- Finished matches are written to `cw_match_history` and `cw_user_stats`; profile returns the last 10 matches.
- The deck is reduced to 5 hurdle types with values published by `GET /game/config`.

Still open in the frontend (same branch, next phase):

- Saboteur: the whole 96 x 96 map is shown at once, clicks rarely select a valid tile, and the selected-hurdle bar covers the bottom of the map. Only 5 of the 9 backend hurdle types are offered, and the deck's costs (for example Road Block 20) differ from the backend (25).
- Draw: "Offer Draw" sent no request in the test and the opponent has no accept/decline prompt. There is no forfeit button in the match screen.
- Many HUD values are static placeholders (destination 820m, "Main St. & 3rd Ave", ability timers, "+10 in 00:18", "0 / 12", "1,248 players online", the A/B/D/E overview map).
- Layout: the loading screen's Cancel button overlaps step 03, error toasts cover the ability/hurdle cards, and nav bars differ between screens.
- The match screens do not yet use the new state fields (pacing, radar, route help, events, `activeHurdles` tile lists) or `GET /game/config`.

## Confirmed gaps / limitations

- Backend tests cover polling, timeout and the rules engine (movement pacing, footprints, placement rules, energy, every enabled hurdle effect, abilities, lives, delivery, routes, radar). The main app still needs automated coverage for auth, matchmaking, map conversion, action retries/concurrency and history persistence; those were checked only by the manual live smoke test below. The Phaser POC has no project-owned test suite.
- The cache server is in-memory and process-local. Restarting it loses auth session metadata, matchmaking queues, bootstrap maps, idempotency/rate-limit state, and active match state. This is a local/internal service design, not durable persistence.
- The main app has SQL schema files but no migration runner or documented deployment setup. Startup scripts set local development defaults; production configuration and deployment behavior are not established by those scripts.
- The database password now comes only from the environment or the gitignored `courier-war-game/.env`. The startup scripts and `.env.example` still define development cache-key and JWT defaults, and the cache server ships public local-dev API keys in `config/auth.php` (overridable with `CACHE_NORMAL_API_KEY`/`CACHE_ADMIN_API_KEY` or a gitignored `config/auth.local.php`). Replace all of these before any shared deployment.
- Some Home navigation/settings items currently display “not available in the prototype yet”. Check `frontend/src/pages/home/HomeSetupPage.ts` before treating those sections as implemented.
- History is written when a request first sees an ended match (an action, a poll or the result call). If the DB is down at that moment, the write is retried on a later request; if the cache entry expires first, that match is never recorded.
- The development PHP server handles one request at a time, so concurrent actions on one match are serialized. A multi-process server would need a cache-side lock or compare-and-set, which `SimpleCachingServer` does not offer.
- Balance values come from bot simulation; they still need human play-testing.
- The root `README.md` is minimal and `GameDesignDocument.md` is empty. `courier-war-game/planv1.md`, `frontend/src/game/v7/plan.md`, `backend/mapgeneration.md`, and several prototype `working.md`/`todo.md` files contain plans or instructions from earlier development stages. They are not reliable descriptions of current completion.
- `backend/auth/JwtVerifier.php` has comments saying base64url decoding is unfinished, although the implementation exists below those comments. This is stale commentary; verify behavior before changing code based on that wording.

## Next useful work

1. Expand automated coverage across main backend gameplay rules/services, API contracts, frontend payload conversion, and Phaser-independent movement/input rules.
2. Verify deterministic map snapshots and validation over a seed set, including start-to-delivery reachability and all generated feature constraints.
3. Exercise the complete two-session gameplay loop and all endings, including reconciling concurrent actions and out-of-order polling.
4. Add automated tests for history/stats persistence; verify DB schema setup, cache/bootstrap startup, and user-visible failure paths when DB/cache is unavailable.
5. Replace or complete the home navigation placeholders once their intended behavior is defined; update the root README and retire/update stale implementation plans as part of future feature work.
6. Decide and document production-grade secret/configuration, database migration, and cache durability/deployment requirements before deployment work.

## Not yet verified in this repository

Targeted polling, version, timeout, build, map-generation, and local HTTP proxy checks have been recorded in [development-and-testing.md](development-and-testing.md). Treat the following as open until someone records evidence:

- Auth lifecycle, cookies, CSRF enforcement, refresh rotation, guest cleanup, and account validation against a real DB.
- Match queue correctness across role preferences, difficulty, cancellation, multiple sessions, stale entries, and concurrent requests.
- Main backend map output across seeds and agreement between serialized PHP maps and frontend renderer expectations.
- Game action rule coverage, idempotency under retries, stale-version conflicts, and client state recovery after a rejected action.
- All hurdle and ability effects, expirations, timer resolution, draw/forfeit flows, and final stat/history writes.
- Cache restart/failure handling while users are queued or matches are active.
- Full visual playthrough at relevant desktop sizes, including loading/waiting/disconnected/result screens.

When a scenario is tested later, add command/setup and outcome here; do not promote a planned test to a completed one without a recorded result.

### 2026-12-15 live backend smoke test (branch `cw-gameplay-complete-v1`)

With the stack started by `scripts/start-all.sh`, a two-guest script drove the real API once per difficulty: game config, matchmaking stats, queue and cancel, joining, per-role state views, 15 paced moves along route help (an early move returned 409), Speed Boost and its cooldown, a Road Block ahead of the Courier, rejected placements (on the Courier, on cooldown, disabled type), the Saboteur's radar position lagging the real one, forfeit, result with `historySaved`, and the win in `GET /profile` recent matches. Easy and Medium passed 37/37 checks, Hard 24/24 (no route help, so no movement section). Timer expiry, lives running out, draw agreement and delivery were covered by the engine unit tests, not by this live run.
