# Courier War city run (preview)

A playable courier-versus-saboteur run through an isometric city drawn with hand-made SVG assets.
The courier rides the roads with the arrow keys from the start to a delivery point on the far side
of the map, in city traffic. The saboteur, a bot or a second player with the mouse, plays the main
game's five hurdles in its way. Lives, the Q / W / E abilities, hurdle energy, cooldowns and
durations use the main game's values.

This folder is a preview only. The game does not use it yet. If you approve it, the plan for
moving it into the game is in [Merging into the game](#merging-into-the-game).

![Riding through Grid city on autopilot against the saboteur bot](screenshots/01-play-grid-city.jpg)

| | |
| --- | --- |
| ![Night run in Central park](screenshots/02-play-central-park-night.jpg) | ![Reveal Route showing the way around hurdles](screenshots/03-play-reveal-route.jpg) |
| ![The saboteur's deck and hurdles on the courier's way](screenshots/04-play-hurdles.jpg) | ![Ring road in the map viewer](screenshots/05-viewer-ring-road.jpg) |
| ![Lake city in the map viewer](screenshots/06-viewer-lake-city.jpg) | ![River city in the map viewer](screenshots/08-viewer-river-city.jpg) |

More: [Central park](screenshots/07-viewer-central-park.jpg), [Grid city](screenshots/09-viewer-grid-city.jpg),
[Lake city downtown](screenshots/11-viewer-lake-downtown.jpg), [every asset](screenshots/10-asset-gallery.jpg).

## Three versions

Each version lives on its own branch. To try another one, switch branch with
`git checkout <branch>` and reload `index.html`.

| Branch | What it is |
| --- | --- |
| `cw-map-city-v1-autorun` | The city map with a courier that drives itself from start to delivery |
| `cw-map-city-v2-lanes` | Lane driving: car-style steering, lane changes and indicators, fog of war, saboteur bot |
| `cw-map-city-v3-game` | This version: the game as it should play. Tile-by-tile courier, no fog, the full hurdle deck, a second-player saboteur |

Version 3 changes three things from version 2:

- **Movement is tile by tile, as in the main game.** The backend moves the courier one tile per
  step, so this version can move into the game without new movement rules. Lane steering was
  hard to control.
- **No fog.** You see the city around you, and the minimap shows the whole map.
- **Every hurdle in the game's deck is playable**, by the bot or by a second player.

## Open it

Nothing to install, and no server is needed.

- **Double-click `index.html`** to open it in your browser. `assets.html` shows every sprite.
- If your browser blocks local files, serve the folder instead:

  ```bash
  php -S 127.0.0.1:5190 -t courier-war-city-map
  ```

  then open <http://127.0.0.1:5190/>.

## Playing the courier

After a 3-2-1 countdown, the timer starts at about 2:10 (it depends on the map). Reach the red
delivery beacon before the timer runs out, without losing all three lives.

The four arrow keys are the four road directions on screen:

| Key | Direction on screen |
| --- | --- |
| ↑ | up-right |
| → | down-right |
| ↓ | down-left |
| ← | up-left |

Arrows on the road next to the courier show which key goes which way. The key you pressed
glows orange until you take that turn.

| Key | Action |
| --- | --- |
| Arrow key | Ride that way. Press it early and the courier takes that road at the next junction where it exists. The opposite key turns around at once |
| Space | Brake (hold) |
| Q / W / E | Speed Boost (5 s) · Shield (6 s, takes one life loss or smashes one closed road) · Reveal Route (6 s) |
| P | Autopilot on or off |
| R · Enter · N | Restart · next map (after a run) · day or night |

### City rules

- **Roads and bridges only.** The courier never goes through buildings, parks or water.
- **Traffic.** Cars keep to the right and turn at junctions.
  - Cars brake for the courier.
  - The courier waits behind a car going its way. On a wide road it can move across to pass.
- **Stopping.** The courier stops by itself:
  - at a dead end;
  - at a closed road (road block or closed gate);
  - at a red light;
  - at a moving barrier.

  At a red light or a barrier, pressing on runs the light or crashes through the barrier. That
  costs a life and a 1.5 s stun, unless the Shield is up.
- **Lights are green** until the saboteur turns one red.

## Playing the saboteur

Choose **Saboteur: Bot**, **2nd player (mouse)** or **Off** in the toolbar.

As the second player:

- pick a hurdle card (or press 1–5);
- click a road on the map or on the minimap; a green outline under the mouse means it fits;
- right-click or Esc cancels.

The courier keeps the arrows, Space and Q / W / E, so both players fit on one keyboard and mouse.

| Hurdle | Energy | Lasts | Cooldown | Effect |
| --- | --- | --- | --- | --- |
| 1 Road Block | 25 | 7 s | 9 s | Closes the whole width of a road |
| 2 Traffic Jam | 20 | 8 s | 8 s | 5 tiles of parked traffic: the courier is 2.5× slower there |
| 3 Red Light | 15 | 6 s | 7 s | Turns a junction red. Running it costs a life |
| 4 Moving Barrier | 25 | 8 s | 12 s | May land 3 tiles from the courier. Crashing through costs a life |
| 5 Closed Gate | 25 | 9 s | 14 s | Shuts a whole bridge |

The saboteur has these limits:

- **Energy:** starts at 80, refills at 7 a second, holds at most 100.
- **Hurdles:** at most 5 at once, none overlapping.
- **Distance:** no hurdle tile within 5 steps of the courier (the barrier: 3) or 4 of the
  delivery.

These are the Medium values from the game's `HurdleConfig` and `DifficultyConfig`. The bot plays
from the same deck, a bit slower than a sharp human: one hurdle every 6–10 s, at most 3 at once.

Unlike the game, both players see everything here; the game's radar pings for the saboteur are
not in this preview.

### Finding the way

- **The delivery** is always shown as a light beacon, a pin on the minimap and a red arrow at the
  screen edge with the distance. The minimap also shows your trail and every hurdle.
- **Reveal Route (E)** draws the cheapest way around the current hurdles for 6 seconds.
- **Zoom:** scroll or + / − to see more of the city; the camera follows the courier.

### The five maps

Each map uses a different city plan, so the middle of the city looks different. Start and
delivery sit in opposite corners, at different tiles on every map. The **Drive** column gives
the shortest driving route in tiles.

| Map (seed) | Middle of the city | Start → delivery | Drive |
| --- | --- | --- | --- |
| Grid city (20260531) | Avenues on a shifted grid | left → top-right | 182 |
| Central park (20261216) | A large park ringed by a road and towers | top → bottom | 171 |
| Lake city (880001) | A lake with two wide bridges | right → left | 169 |
| Ring road (31415) | A ring of avenues around downtown, with spokes | bottom → top | 175 |
| River city (77777) | A river across the map, crossed by three bridges | top → bottom | 178 |

### Map viewer

**Map viewer** (or `?mode=view`) shows the whole city with no fog and a free camera:

- drag to move and scroll to zoom;
- hover a tile for its details;
- buttons for the whole city, start and delivery;
- game routes (tunnels and shortcuts) and a tile grid.

### URL options

**Play mode:**

| Option | Effect |
| --- | --- |
| `?seed=880001` | Open this map |
| `&auto=1` | Start on autopilot |
| `&saboteur=bot` | Saboteur: `bot` (default), `player` (second player) or `off` |
| `&night=1` | Start at night |
| `&traffic=0` | No cars |
| `&ui=0` | Hide the panels |

**Map viewer only:**

| Option | Effect |
| --- | --- |
| `&tile=48,48` | Centre on a tile; also `downtown`, `start` or `delivery` |
| `&zoom=1.2` | Zoom level |
| `&routes=0` | Hide tunnels and shortcuts |
| `&grid=1` | Show the tile grid |
| `&follow=1` | Follow the courier |

## Where the maps come from

The layouts come from `tools/PreviewCityMapBuilder.php`, a preview generator built on the game's
backend generator. It reuses the backend classes unchanged (zones, roads, parks, lakes, bridges,
tunnels, shortcuts, junctions, signals, hurdle candidates) and checks every map with
`CityMapValidator`, as the game does.

It changes three steps:

1. **Avenues follow a plan:** grid, central park, lake, ring road or river. The game's own
   generator always uses the same 3 × 3 grid, so its maps look alike in the middle.
2. **Every road can be reached by driving.** Any road piece the plan cuts off is joined back with
   a short local road, never through a tunnel or an alley.
3. **Start and delivery** are in opposite corners. The delivery is the valid road tile with the
   longest driving distance from the start, on a straight stretch of road.

The game itself is unchanged: it still uses `CityMapGenerationBuilder`, and nothing in
`courier-war-game/` is touched.

### What is real and what is decoration

Every road, park, lake, bridge, tunnel, shortcut, signal, start and delivery tile is exactly what
the generator exported. The look is decoration chosen from the seed:

- buildings by district;
- lane markings and crosswalks;
- trees, lamps, benches and fountains;
- night lighting.

The districts follow each plan's downtown: towers in the centre, a midtown band around it, an
industrial corner and residential corners.

## Folder layout

```text
courier-war-city-map/
├── index.html            the game page (play mode and map viewer)
├── assets.html           gallery of every sprite (day and night)
├── css/viewer.css
├── js/
│   ├── CityMapModel.js       reads a map: tile kinds, districts, road directions and bands
│   ├── CityDecorator.js      picks the building, tree or prop for every tile
│   ├── GroundPainter.js      paints roads, markings, sidewalks, lawns, water and bridges
│   ├── TrafficSimulation.js  city traffic: lanes, turns, U-turns, giving way, red lights, road blocks
│   ├── GameSession.js        timer, lives, abilities, active hurdles, trail
│   ├── Hurdles.js            the saboteur's deck: hurdle rules, footprints, energy, placement checks
│   ├── TileCourier.js        the courier on the road grid: arrow keys, stops, autopilot, route costs
│   ├── SaboteurBot.js        plays hurdles from the deck on the courier's predicted way
│   ├── CityRenderer.js       camera, ground chunks, depth-sorted sprites, hurdles, key arrows, beacon, night, minimap
│   └── main.js               toolbar, HUD, keyboard and mouse, URL options
├── assets/               164 SVG files (82 sprites × day/night) and asset-manifest.js, all generated
├── maps/city-maps.js     the five exported maps
├── screenshots/          the pictures above
└── tools/
    ├── PreviewCityMapBuilder.php the five city plans on top of the backend generator
    ├── export-maps.php           exports maps to maps/city-maps.js
    ├── build-assets.mjs          draws every SVG asset (Node, no packages)
    └── capture-screenshots.mjs   headless screenshots and an error check
```

The scripts are plain browser scripts (no build step, no framework), so the page opens from disk.

## Change it

```bash
# from the repository root
node courier-war-city-map/tools/build-assets.mjs                       # redraw the assets
php  courier-war-city-map/tools/export-maps.php                        # re-export the five default maps
php  courier-war-city-map/tools/export-maps.php 12345 777:ring 9:river # or your own seeds (seed or seed:plan)
node courier-war-city-map/tools/capture-screenshots.mjs                # refresh screenshots/ and check for page errors
```

- **Rules and timings:** lives, stun and abilities at the top of `js/GameSession.js`. The timer
  is `timeLimitFor` in `js/main.js`.
- **Courier:** speeds by road class (tiles per second) and acceleration at the top of
  `js/TileCourier.js`. Car speeds and density are at the top of `js/TrafficSimulation.js`.
- **Hurdles:** costs, durations, cooldowns, energy, active limit and safe distances at the top of
  `js/Hurdles.js`. How often the bot plays is at the top of `js/SaboteurBot.js`.
- **Assets:** every sprite is a function in `tools/build-assets.mjs` that draws on a 64 × 32 px
  isometric tile. The courier is `courier-px/nx/py/ny`, the road block is `roadblock-x/y`.
- **Screenshots:** the screenshot script borrows `playwright-core` from
  `courier-war-game/frontend/node_modules` (run `npm install` there once). It uses the installed
  Edge or Chrome; set `CW_BROWSER_CHANNEL=chrome` to choose Chrome.

## Merging into the game

Not done yet. This is the plan if the preview is approved.

1. **Generator.** Move the three preview steps (avenue plans, road connectivity, opposite-corner
   start and delivery) into the backend's `CityMapGenerationBuilder`. Then run the backend tests
   and `CityMapValidator` on a range of seeds.
2. **Movement.** The movement already matches the game: one tile per step on drivable tiles. The
   client sends the direction the player pressed, and the rules engine checks each step:
   - stops at closed roads;
   - a life lost for a red light or a barrier;
   - slow steps in a jam.

   `TileCourier.decide()` and `stopFor()` are the rules to port. Traffic can stay on the client as
   scenery: it is seeded, so both players see the same cars. The game would then drop its rule
   that cars block the courier, or the server would simulate the cars.
3. **Hurdles and abilities.** The five hurdles, their footprints and the placement checks in
   `js/Hurdles.js` follow `HurdleConfig`, and the abilities follow `AbilityConfig`. The values
   should come from `GET /game/config` instead of being copied.
4. **Saboteur view.** In the game the saboteur sees the courier only by radar pings. The deck
   panel and the mouse placement (map and minimap, green or red preview) carry over as the
   saboteur's screen.
5. **Rendering.**
   - Load the SVG sprites as Phaser textures from the manifest (64 × 32 tiles, or at half scale).
   - Port the decorator and ground painter to TypeScript, and sort sprites by `x + y`.
   - The key arrows, beacon, edge arrow and minimap become the Courier HUD.

## Checks

Last run: 2026-12-16 on Windows, Edge headless, 1600 × 900.

### Maps

All five maps exported, and each passed `CityMapValidator` with 0 warnings. Every road tile can
be reached by driving from the start.

### Simulations in Node

All five maps, the real scripts, 30 steps a second.

| Test | Result |
| --- | --- |
| Autopilot, no saboteur | Delivered on every map in 46–60 s |
| Autopilot against the saboteur bot | Delivered on every map in 67–101 s with no lives lost (the time limits are 125–135 s). The bot played 6–10 hurdles a run, of every type |
| Courier position | On a road tile in every sample |

### Rule tests (Node, all five maps)

- **Red light:** the autopilot stops and waits. Pressing on runs the light: lives go from 3 to 2.
  With the Shield up, no life is lost.
- **Road block:** the courier stops one tile before it, and the opposite key turns it around.
- **Traffic jam:** top speed drops from 3.2 to about 1.3–1.5 tiles a second.
- **Moving barrier:** the courier stops in front of it; pressing on crashes through (3 → 2 lives).
- **Random drive:** 90 s of random key presses in traffic stayed on the road in all 2,700
  samples.

Ring road has no straight road long enough from the start for the road block, jam and barrier
tests, and River city has none for the road block and jam tests. Those were checked on the other
maps.

### Browser (Edge headless)

These all worked, with no page errors:

- the countdown;
- riding with an arrow key and stopping at a dead end;
- the opposite key turning around;
- the second player placing a road block, a traffic jam and a red light by clicking the minimap
  (energy 80 → 55 → 36 → 21);
- a closed gate being refused for lack of energy;
- the autopilot delivering against the bot;
- `capture-screenshots.mjs` saving all eleven pictures.

### Speed (headless)

| View | Frames per second |
| --- | --- |
| Play mode | 78–91 |
| Map viewer | 81–144 |

Real players and real GPU browsers have not been tested yet.
