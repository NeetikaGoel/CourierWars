# Gameplay and map reference

## Match loop

Two authenticated players (registered or guest) are matched by role preference and difficulty. One becomes the Courier, the other the Saboteur. The match starts `MatchConfig::MATCH_START_COUNTDOWN_MS` (5 s) after the second player joins, so both clients finish loading before the clock runs: the timer stays full until `startedAtMs`, and moves, abilities and hurdles sent earlier are rejected with "match has not started yet". The match screen shows a 5-4-3-2-1-GO countdown over the map. The Courier walks a generated 96 x 96 city to the delivery point before the timer runs out. The Saboteur cannot see the Courier directly: a radar ping shows the Courier's position every few seconds, and the Saboteur spends energy on hurdles to slow, block or hurt the Courier.

A match ends when:

| End | Winner |
| --- | --- |
| Courier reaches the delivery tile | Courier |
| Timer reaches zero | Saboteur |
| Courier loses the last life | Saboteur |
| A player forfeits | The other player |
| Draw offer accepted | Nobody (draw) |
| Waiting player cancels before an opponent joins | Nobody (cancelled, not counted in stats) |

Every finished match is written once to `cw_match_history` and both players' `cw_user_stats` rows (one transaction; see `MatchHistoryService`).

## Where the rules live

All match rules are in one pure class, `backend/service/MatchRulesEngine.php`. It takes the match state, a compact rules grid and the current time, and returns the new state. Services (`MovementService`, `HurdleService`, `AbilityService`, `DrawService`, `MatchLifecycleService`) are thin wrappers that run it through `MatchActionRunner` (idempotency, role check, timer settle, version bump, history write, cache store, per-role view). The balance simulator uses the same engine, so simulated and real matches follow identical rules.

`MatchRulesGrid` is a ~74 KB per-seed summary of the 4 MB map (tile costs, road codes, signal junctions, bridge/tunnel/shortcut tiles, zones and a distance-to-delivery field). It is built once per map and cached in the cache server, plus a local file copy in the system temp folder (`courier-war-rules-grid/`), so actions never reload the full map. `GET /matches/{id}/map` also sends it to the client as `rulesGrid`; `frontend/src/game/v7/rules/MatchRulesGridClient.ts` is a TypeScript port of the footprint code used for the Saboteur's hover preview, and `frontend/tests/MatchRulesGridParity.test.mjs` checks it against server output (regenerate the fixture with `php backend/scripts/rules-grid-fixture.php`). The server still decides every placement.

`GET /api/v1/game/config` publishes every tunable value below (difficulty profiles, abilities, hurdles, energy, hotkeys). The frontend reads that endpoint; it should not hardcode these values.

## Courier

- Moves one tile per request with arrow keys. The server paces movement: the next step is allowed at `nextMoveAtMs`. Step time = `BASE_MOVE_DURATION_MS` (300 ms) x tile cost x active slow multiplier x Speed Boost multiplier. A step more than 80 ms early is rejected with 409.
- The Courier rides only where a vehicle can drive: roads, bridges, and a short tunnel or shortcut run that crosses a road. Tunnels under buildings, alleys through blocks and park paths are not walkable (`CityMapDrivableGraph::walkableRestrict`), so the Courier never passes through a building.
- Tile costs come from `CourierMovementConfig`. Avenues are fastest, then district roads, then local roads; bridges have their own cost.
- Losing a life stuns the Courier for 1.5 s.
- Abilities (`AbilityConfig`):

| Ability | Key | Lasts | Cooldown | Effect |
| --- | --- | --- | --- | --- |
| Speed Boost | Q | 5 s | 20 s | Step time x 0.65 |
| Shield | W | 6 s | 25 s | Pass through one Road Block, red light or barrier without losing a life |
| Reveal Route | E | 6 s | 20 s | Shows the safest route around active hurdles, on any difficulty |

## Saboteur

- Energy: max 100, starts at 80, refills continuously at the difficulty's rate.
- Hurdles cannot be placed on the start or delivery tile, on top of another hurdle, or closer to the Courier than the hurdle's minimum distance (5 tiles; Moving Barrier 3).
- Road hurdles cover the full road width (up to 3 lanes) at the target; Traffic Jam also stretches 5 tiles along the road. Red Light covers the 3 x 3 junction around a signal. Closed Gate closes a whole bridge, tunnel or shortcut.
- Deck (`HurdleConfig`; durations are scaled by the difficulty multiplier). A hurdle always lasts its default duration: `requestedDurationMs` is still accepted by the API but ignored, because all durations cost the same energy and a free choice would always be the longest.

| Hurdle | Key | Targets | Effect | Duration | Cooldown | Energy |
| --- | --- | --- | --- | --- | --- | --- |
| Road Block | 1 | Road | Impassable | 7 s | 9 s | 25 |
| Traffic Jam | 2 | Road (5 tiles long) | Step time x 2.5 | 8 s | 8 s | 20 |
| Red Light | 3 | Traffic signal junction | Entering costs a life | 6 s | 7 s | 15 |
| Moving Barrier | 4 | Road, can be close (3 tiles) | Hazard: costs a life once, then removed | 8 s | 12 s | 25 |
| Closed Gate | 5 | Bridge, tunnel or shortcut | Impassable | 9 s | 14 s | 25 |

Construction Work, Broken Road, Security Checkpoint and Wrong Direction Sign still have rules in `HurdleConfig` but are switched off (`ENABLED_HURDLE_TYPES`). Simulation showed they added little beyond the five above, and the smaller deck is easier to learn. To turn one back on, add it to `ENABLED_HURDLE_TYPES` and re-run the balance simulator.

## Match screen controls

| Role | Control | Action |
| --- | --- | --- |
| Courier | Arrow keys (hold to keep walking) | Move one tile per step at the server's pace |
| Courier | Q / W / E | Speed Boost / Shield / Reveal Route (from `GET /game/config`) |
| Both | C or Space | Recentre the camera (Courier: follow again after dragging) |
| Saboteur | 1-5 or click a card | Select a hurdle; the map shows its footprint in green (valid) or red (invalid) under the cursor |
| Saboteur | Click a road | Place the selected hurdle |
| Saboteur | Esc | Clear the selection |
| Both | Offer Draw / Forfeit / logo | Draw offer (expires after `drawOfferTtlMs`), forfeit with confirmation; the logo also asks before forfeiting |

Every number in the HUD (timer, lives, energy and its refill rate, cooldowns, costs, durations, radar interval, active-hurdle limit) comes from the match state or `/game/config`. The client converts server timestamps with a latency-filtered clock offset (`serverClockOffsetObserve` in `MatchLiveView.ts`: the largest `serverNowMs - receivedAt` of the last 15 s), so slow responses do not delay the Courier's next step.

## Difficulty

Difficulty changes what each player knows and how strong the Saboteur is, not just the timer (`DifficultyConfig::PROFILE_BY_DIFFICULTY`):

| | Easy | Medium | Hard |
| --- | --- | --- | --- |
| Timer | 70 s | 85 s | 115 s |
| Courier route help | Safest route around hurdles | Shortest route (ignores hurdles) | None |
| Radar ping | every 2 s | every 2.5 s | every 3 s |
| Hurdle duration | x 0.8 | x 1.0 | x 1.3 |
| Energy refill | 6 / s | 7 / s | 8 / s |
| Hurdles active at once | 4 | 5 | 6 |
| Courier lives | 3 | 3 | 2 |

Hard gives the Courier more time because they have to find their own way against longer, more frequent hurdles.

## Bot opponent

Vs Bot and Practice matches put a bot in the other seat. `MatchBotEngine` holds the bot decisions (the same functions the balance simulator plays, so the simulator's balance numbers describe these bots). `MatchBotService` plays them on the live server. There is no game loop: every poll and every player action first replays the bot's decisions in 50 ms steps from its last step up to now (`PollingStateService::endedStateSettle`), so the bot acts at the right moments and always before the player's own action. After a long gap (a hidden tab) it replays only the last minute.

- **Courier bot:** plans the cheapest route around the hurdles it has noticed, waits at short red lights, and uses Shield and Speed Boost.
- **Saboteur bot:** sees the Courier only at radar pings, guesses where it is now, and aims the best affordable card ahead of it.
- **Strength:** `BotConfig` sets how late a hurdle is noticed, how far the route judgement is off, extra step and turn delay (Courier), and the time between decisions and the aim error (Saboteur). Steady is the simulator's balanced human; Casual is slower and sloppier; Intense reacts in about 0.4 s and aims exactly.
- **State and privacy:** the bot's memory is `state.bot`. The view removes it, because the Courier bot's plan is its route; the player only sees `opponentIsBot` and `botIntensity`. Draw offers are refused in bot matches.
- **Timers:** Practice sets `timerEnabled: false`; the server keeps a 30-minute cap, and the HUD shows ∞.
- **Results:** results are saved to `cw_bot_match_history`.

## Balance tuning

`backend/scripts/balance-simulate.php` plays bot-versus-bot matches through the real engine on real generated maps. The Courier bot has human-like reaction time, route noise and turn delay that grow with difficulty; the Saboteur bot only sees radar pings and aims with error.

```bash
cd courier-war-game
php -d opcache.enable_cli=1 -d opcache.jit=tracing -d opcache.jit_buffer_size=64M \
  backend/scripts/balance-simulate.php 60 10 880001          # win rates at current timers
php ... backend/scripts/balance-simulate.php 60 10 777001 measure   # no time limit; prints the fair timer
```

The `measure` mode reports `fairTimerS`, the timer at which each side wins half the matches. Results used for the current values, on the city-plan maps (start and delivery about 170 driving tiles apart):

| Difficulty | Fair timer (24 matches, 6 maps, seed 777001) | Courier / Saboteur wins at 70/85/115 s (30 matches, 8 maps, seed 880001) | Avg match | Hurdles per match |
| --- | --- | --- | --- | --- |
| Easy | 68.7 s (was 69.0) | 83% / 17% (was 57% / 43%) | 61.2 s | 19.6 |
| Medium | 85.3 s (was 84.3) | 53% / 47% (was 60% / 40%) | 75.5 s | 26.8 |
| Hard | 147.8 s (was 122.4) | 43% / 57% (was 43% / 57%) | 102.5 s | 37.5 |

The "was" values are the same runs with the earlier radar (2.5 / 3 / 4 s); the new values use 2 / 2.5 / 3 s (`cw-match-feedback`). A second seed (24 matches, 6 maps, seed 424242) gave Courier wins of 75% → 58% (Easy), 46% → 46% (Medium) and 54% → 50% (Hard). At these sample sizes a swing of ±10 points is noise; the Hard fair timer rising to 148 s is the one signal that the faster radar may favour the Saboteur on Hard. The timers were not retuned.

The simulated Courier models the client's auto-stop (a red light or barrier that reached the screen stops it on the next tile) and never spends its last life on a red light or barrier.

Findings that shaped the values: on the old maps with nearby start and delivery, at a 300 ms pace the Courier won every match against 2-3 minute timers; Road Block alone is worth about 20 s of delay; a Moving Barrier that costs a life needed a 3-tile minimum distance and 25 energy to stay fair. Re-run the simulator after changing any value in `DifficultyConfig`, `HurdleConfig`, `AbilityConfig` or `CourierMovementConfig`.

## Official map path

The main app uses backend-generated maps. `MapGenerationService` orchestrates the PHP generators under `backend/map/generation/`, then serializes a readable snapshot through `backend/map/serializer/`. `MapBootstrapService` stores bootstrap maps and match map snapshots in the cache, packed by `cache/MapSnapshotCacheCodec.php` as gzip-compressed JSON (about 100 KB instead of 4.4 MB; plain snapshots in the cache still read). The cache server keeps values as decoded PHP arrays, so plain snapshots used to exhaust its 128 MB memory limit after a few matches. `MatchMapController` serves the map assigned to a participant (loaded once per match by the client). `MapController` also exposes current metadata and a seeded preview endpoint for development.

Current map generation settings in `backend/config/MapGenerationConfig.php` describe a 96 x 96 tile map, 3 x 3 zones, 32 x 16 pixel isometric tiles, seed-based generation and validation retries. The generator composes zones, roads, parks/lakes, bridges, tunnels, shortcuts, start/delivery points, traffic signals, and hurdle candidates.

Every map follows one of five city plans (`constants/CityPlanValue.php`; the plan is the seed modulo 5): **Grid city** (avenues on a shifted grid), **Central park**, **Lake city** (a lake crossed by wide bridges), **Ring road** and **River city** (a river crossed by three bridges). `CityMapPlanRoadNetworkGenerator` draws the plan's avenues and landmark; `CityMapDrivableGraph` joins any road piece the plan cut off back to the network and then leaves only drivable tiles walkable; `CityMapPlanStartDeliveryPlanner` puts start and delivery near opposite corners, with the delivery the valid road tile farthest from the start by driving distance. The snapshot's `cityPlan` field carries the plan, its label, the downtown tile and that route length. `MapGenerationConfig::FEATURED_MAP_SEEDS` holds one checked seed per plan.

The frontend receives `BackendCityMapPayload` and renders it with the isometric city from `courier-war-city-map/`: `game/city/CityMapDataConverter.ts` turns the payload into the renderer's map data (same tile codes as `tools/export-maps.php`), and `CityMatchGameController.ts` maps the live state onto the renderer: courier position, hurdles, red signals (a Saboteur red light is drawn 1.7× larger with a pulsing red ring), radar ping and trail. The Courier gets a follow camera; each step's animation is stretched by the measured pause before the next step (a running average, capped at half a step), so the ride stays continuous instead of stop-start. The Saboteur's camera starts at a wider zoom (0.85, the Courier's is 1.25) on the Courier's last radar ping and eases after each new ping; dragging, the wheel, the arrow keys or the minimap take it over for 5 s, and C hands it back. Both have a minimap (in the right rail, below Active Effects) and day/night and traffic toggles (N / T, remembered in `localStorage`); city traffic is decoration and does not change the rules. Map payloads now carry map version `v2` / generation `city_map_generation_v8`, so caches from the older generator are not reused. The frontend V7 `cityMap/rules/` and `cityMap/generation/` modules are for prototype/debug and hover prediction only; the server decides.

For older manual curated layouts and prototype controls, read [prototypes-and-history.md](prototypes-and-history.md).
