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

Fixed in the frontend on the same branch (verified by `npm run build`, `npm test` and headless two-player Playwright runs on all three difficulties; screenshots were reviewed):

- Match screens read `/game/config` and the live state: config-built ability cards (Q/W/E) and hurdle deck (1-5, Esc) with cooldown bars and disabled reasons, live timer/energy/radar, nearby and active hurdle lists, active effects, route-help mode, a Saboteur overview minimap, event notices (life lost, shield, hurdle placed, ability used, delivered), the start countdown, a draw-offer expiry countdown, and a Forfeit button. The static placeholders (820m, street names, "+10 in 00:18", "0 / 12", the A/B/D/E overview) are gone.
- `PhaserMatchGameController` looked up the scene before Phaser had booted, so every later `applyState` and hurdle selection was silently dropped. The Courier's second step was always rejected ("courier position does not match server state") and the Saboteur could never place a hurdle. The controller now finds the scene when it is ready and queues state until then.
- The client clock offset was recomputed from each response, so a slow poll delayed the Courier's next step by the poll's latency (about 1 step/s). The latency-filtered offset brought a scripted Courier from 55 to about 125-146 steps per minute.
- The runtime map layer was rebuilt every frame; it is now rebuilt on state change and every 500 ms (headless Saboteur frame rate 2 → 5-15 fps).
- The Courier skips its poll while its own move responses are fresh, halving load on the single-threaded dev server.
- The result page showed invented values (distance in km, prediction accuracy, routes changed, "Traffic Light" most used, and a fake Courier win when loading failed). It now shows only result-API fields, lists hurdles from the deck, and says "Result Unavailable" on error.
- The loading screen overlap, waiting-screen fake numbers and home placeholders were fixed earlier on the branch; notices in a match sit above the bottom dock instead of over the HUD.
- The result screen said "Victory" to both players; it now says "Victory" to the winner and "Defeat" to the loser, using the result API's `assignedRole`. Result-page notices sit above the action dock instead of over the match chips.
- Notices on the other screens now appear below the header instead of over the nav. The result page's action bar is a full-width opaque dock, so the summary no longer shows through around it. The matchmaking screen has the same How To Play nav item as home and loading. Verified on screenshots from `npm run screenshots`.

Fixed on `cw-game-city-screen` (verified by `npm run build`, `npm test`, `php backend/tests/run.php` and two headless two-player matches; screenshots were reviewed):

- The match map is the isometric city renderer (see [gameplay-and-map.md](gameplay-and-map.md#official-map-path)); the page's separate Saboteur overview minimap was removed because the city draws its own.
- The cache server died with "Allowed memory size of 134217728 bytes exhausted" after a few matches, and every later sign-in failed with `INTERNAL_ERROR`. Map snapshots are now stored compressed (4.4 MB to about 100 KB each).

Added on `cw-game-bots` (verified by `php backend/tests/run.php` with 27 new bot assertions, the balance simulator giving identical output before and after the bot logic moved into `MatchBotEngine`, a headless vs-bot match with the bot Courier delivering, a practice match with the bot Saboteur placing hurdles, the waiting-screen bot fallback, and the two-player run):

- Bot opponents (Vs Bot, Practice), bot strength, custom time limit, city choice, the waiting-screen bot fallback and bot stats in the profile.
- Known limits: the bot is replayed lazily, so two requests racing for the same match could replay the same steps twice; the last write wins, which only matters with concurrent requests (the dev server is single-threaded). The bot does not respond to draw offers (they are refused).

Added on `cw-game-ui-redesign` (verified by `npm run build`, `npm test` with a new level/rank and city-preview test, `php backend/tests/run.php`, headless checks of every page at 1440×900 and 1280×720, and two full two-player matches from `npm run screenshots`):

- One design system and header for every signed-in page (`pages/shared/ui/`), a new home layout with live city previews per plan, a Profile page (level, rank, streaks, per-role and bot records) that replaces the stats panel, and redesigned matchmaking, loading (the city assembles as the real phases finish), result and disconnected screens.
- The landing nav now works and has the same five items as the app header; the disconnected screen's nav items no longer say "not available yet".
- Fixed while testing: the waiting screen's bottom bar was cut off and the result cards overlapped the buttons on 720 px high screens (there is no global `box-sizing: border-box`); in-match notices no longer carry over onto the result screen.
- Not covered: mobile widths below about 820 px were not reviewed.

Added on `cw-ui-royal-shell` and `cw-ui-royal-pages` (verified by `npm run build`, `npm test`, a headless fit check of every page in Edge and Chrome at 1280×720, 1366×650, 1536×730 and 1920×960 that fails on any element past the window or any scrolling box, and two full two-player matches from `npm run screenshots`):

- Royal theme (gold, sapphire Courier, ruby Saboteur; Cinzel, Outfit and Cormorant fonts), role crests instead of pixel art, and a fitted stage: every page is one screen with no scrolling in Edge and Chrome.
- New home, landing, login, register, guest and auth-loading pages; profile, waiting, loading and result pages redone to fit; Mode, City, Difficulty and timer, and Route help are large cards on the waiting screen and the result.
- How To Play is an animated 30-second match with chapters (an in-browser animation, not a video file) beside icon cards for abilities and hurdles; Features and Settings are visual cards.
- Practice no longer offers a time limit (a global `[hidden]` rule was being overridden).
- Not covered: the match screen HUD (stage 3) and screens narrower than 1280 design px are only scaled, not re-laid out.

Changed on `cw-ui-royal-match` and `cw-ui-final-polish` (verified by `npm run build`, `npm test` (18 pass), the same fit check of landing, login, register, guest, home, profile, waiting, loading, match and result in Edge and Chrome with no overflow, scrolling box or page error, and `npm run screenshots`: two full matches, Courier delivered and Saboteur by timer, 12 hurdles accepted, errors none):

- The landing, login, register, guest and auth-loading pages are back to the original design; the original artwork is the tinted backdrop of every other page and the match.
- Mature crests: dark enamel shields with a thin gold rim and engraved glyphs (winged arrow, hooded figure, crown) instead of the bright cartoon crests.
- Practice keeps the time-limit row visible but locked ("Untimed", difficulty tiles show ∞), so it no longer looks changeable.
- The result screen is an arena: outcome banner with Mode, City, Difficulty and Time, a Courier card and a Saboteur card facing each other (the winner crowned and lit in gold), the city in the middle, then Change Setup, Play Again and Profile.
- The match HUD is royal (stats header, match facts panel, icon docks); Courier steps are sent 60 ms early (server tolerance 80 ms) and animated through the measured pause, so movement is continuous; the Saboteur camera follows the Courier's last radar ping at a wider zoom.
- Not measured: smoothness on a GPU-backed (headed) browser; headless runs render in software.

Changed on `cw-ui-neon-polish` (verified by `npm run build`, `npm test` (18 pass), the fit check of landing, login, register, guest, home, profile, How To Play, Features, Settings, waiting, loading, match and result in Edge and Chrome at 1280×720, 1366×650, 1440×900, 1536×730 and 1920×960 with no overflow, scrolling box or page error, screenshots reviewed by eye, and `npm run screenshots`: two full matches, Courier delivered and Saboteur by timer, 13 hurdles accepted, errors none):

- Menu pages, panels and the match screen use the landing palette (black-teal, cyan, red, gold) with the royal fonts; the chart pair was re-validated (Courier #1aa6d6, Saboteur #ff4f57 on #06141d: all checks pass).
- Login, register and guest are one compact game-launcher portal instead of three full-screen forms.
- Guests are invited to Login / Register in the header, the profile hero and the result screen. There is no server call that turns a guest into an account, so guest stats are not carried over; the copy says so.
- Profile and result were redrawn to be read at a glance (fewer words, bigger numbers, icons).
- Not covered: windows narrower than a 1280-design-px stage are only scaled.

Changed on `cw-ui-feedback` (verified by `npm run build`, `npm test` (18 pass), the fit check of home, profile, Features, Settings, waiting, loading, match and result in Edge and Chrome at the five sizes above with no overflow, scrolling box or page error, screenshots reviewed by eye, a headless logo-click check (home, profile, waiting, loading and the live match all reach the start screen; waiting cancels the queue, loading and match ask before forfeiting), and `npm run screenshots`: two full matches, Courier delivered and Saboteur by timer, 10 hurdles accepted, errors none):

- The Courier War logo always opens the start screen (login, register, guest). From the queue it cancels the search first; from loading or a live match it asks, forfeits, then opens the start screen instead of the result.
- Selected choices on the home page (mode, difficulty, bot strength, city, toggles, segmented buttons) use one pink accent (`--cw-pick`); the versus card no longer wraps "Practice bot".
- Profile: one slim band per role and one for bots (record, win ring, wins by difficulty, tool counts) beside the recent matches; the "Form" hexagons are gone and "Avg match" joined the top numbers.
- Features lists the Saboteur's five hurdles with their map sprites; Settings shows the controls as keycaps (arrow cluster, Q/W/E, 1-5, mouse).
- Waiting and loading show the hooded Courier and Saboteur figures from the landing art instead of shields; the loading screen stays at least 3.6 s and the city preview builds more slowly.
- Result: one central scoreboard with big delivery and hurdle numbers around the VS badge, flanked by the two crests.

Changed on `cw-match-feedback` (verified by `php -l`, `php backend/tests/run.php` (137 assertions, 7 new for bot draws), `npm run build`, `npm test` (18 pass, renderer copy in sync), `GET /game/config` serving 2000/2500/3000 ms radar, the balance simulator before and after, and headless vs-bot matches in Edge: hurdle alert, barrier stop card, red-light alert, rail minimap for both roles, draw offered to an Intense bot at 33% delivered and accepted, errors none; the fit check of the match screen in Edge and Chrome at five sizes; `npm run screenshots`: two full matches, 10 hurdles accepted, errors none):

- Radar pings are faster: every 2 s (Easy), 2.5 s (Medium) and 3 s (Hard), was 2.5 / 3 / 4 s. Balance simulator, same seeds before and after: Easy and Medium fair timers unchanged (68.7 vs 69.0 s, 85.3 vs 84.3 s); Hard's fair timer rose from 122 to 148 s, so the Saboteur may now be favoured on Hard (win-rate runs at the 115 s timer: 43% → 43% and 54% → 50% Courier). Timers were not retuned; see [gameplay-and-map.md](gameplay-and-map.md#balance-tuning).
- Draws work against bots: the bot answers at once and accepts unless it is clearly winning (delivery percent at least 10 points ahead of the share of the timer used, or behind by 10 for the bot Saboteur; a Courier on its last life counts 20 points behind; untimed practice compares with half the route). A refusal arrives as a `drawDeclined` match event (a new event type; no existing field changed).
- The Courier sees a big alert naming each hurdle the Saboteur places, and a stop card over the map when a red light, closed road or barrier stops it (what to do and when it clears). A Saboteur red light is drawn 1.7× larger with a pulsing red ring (renderer source in `courier-war-city-map/`, synced).
- The minimap moved from the map corner to the right rail, below Active Effects.
- Not covered: a bot declining a draw in a live match (covered by the unit tests only); the red-light stop card was not caught in a headless run (the barrier card was; both use the same code path).

Still open:

- Balance values come from the bot simulator (about 50/50 on every difficulty). The scripted browser bot is a weaker player than the simulator's bot: it follows the route help blindly, so in browser runs it won some Easy matches and lost others. Retune from play feedback with the simulator (see [gameplay-and-map.md](gameplay-and-map.md#balance-tuning)).
- On Windows the cache server answers many calls in ~15 ms (timer granularity), so a poll costs 80-170 ms on the single-threaded `php -S`. Moves stay within the 400 ms step pace, but the Courier can still lose a few percent of speed when both players poll at once.
- Headless browsers render WebGL in software (5-16 fps measured), so scripted runs move slower than a real GPU-backed browser. A headed (GPU) frame-rate measurement has not been recorded.

## Confirmed gaps / limitations

- Backend tests cover polling, timeout and the rules engine (movement pacing, footprints, placement rules, energy, every enabled hurdle effect, abilities, lives, delivery, routes, radar). The main app still needs automated coverage for auth, matchmaking, map conversion, action retries/concurrency and history persistence; those were checked only by the manual live smoke test below. The Phaser POC has no project-owned test suite.
- The cache server is in-memory and process-local. Restarting it loses auth session metadata, matchmaking queues, bootstrap maps, idempotency/rate-limit state, and active match state. This is a local/internal service design, not durable persistence.
- The main app has SQL schema files but no migration runner or documented deployment setup. Startup scripts set local development defaults; production configuration and deployment behavior are not established by those scripts.
- The database password now comes only from the environment or the gitignored `courier-war-game/.env`. The startup scripts and `.env.example` still define development cache-key and JWT defaults, and the cache server ships public local-dev API keys in `config/auth.php` (overridable with `CACHE_NORMAL_API_KEY`/`CACHE_ADMIN_API_KEY` or a gitignored `config/auth.local.php`). Replace all of these before any shared deployment.
- History is written when a request first sees an ended match (an action, a poll or the result call). If the DB is down at that moment, the write is retried on a later request; if the cache entry expires first, that match is never recorded.
- The development PHP server handles one request at a time, so concurrent actions on one match are serialized. A multi-process server would need a cache-side lock or compare-and-set, which `SimpleCachingServer` does not offer.
- Plans and notes from earlier stages are kept in [notes/](notes/README.md) and in the prototype's `working.md`/`todo.md` files. The notes index marks which ones are historical; they are not reliable descriptions of current completion.
- `backend/auth/JwtVerifier.php` has comments saying base64url decoding is unfinished, although the implementation exists below those comments. This is stale commentary; verify behavior before changing code based on that wording.

## Next useful work

1. Expand automated coverage across main backend gameplay rules/services, API contracts, frontend payload conversion, and Phaser-independent movement/input rules.
2. Verify deterministic map snapshots and validation over a seed set, including start-to-delivery reachability and all generated feature constraints.
3. Exercise the complete two-session gameplay loop and all endings, including reconciling concurrent actions and out-of-order polling.
4. Add automated tests for history/stats persistence; verify DB schema setup, cache/bootstrap startup, and user-visible failure paths when DB/cache is unavailable.
5. Decide and document production-grade secret/configuration, database migration, and cache durability/deployment requirements before deployment work.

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
