# Courier War city run (preview)

A playable courier run through an isometric city drawn with hand-made SVG assets. You ride a
delivery scooter with the arrow keys from the start to a delivery point on the far side of the
map, in real traffic, while a saboteur bot turns lights red and closes roads ahead of you. The
rules follow the main game: lives, the Q / W / E abilities, red lights and road blocks.

This folder is a preview only. The game does not use it yet. If you approve it, the plan for
moving it into the game is in [Merging into the game](#merging-into-the-game).

![Riding through Grid city on autopilot](screenshots/01-play-grid-city.jpg)

| | |
| --- | --- |
| ![Night run in Central park](screenshots/02-play-central-park-night.jpg) | ![Reveal Route showing the way around hurdles](screenshots/03-play-reveal-route.jpg) |
| ![A road block and the minimap](screenshots/04-play-hurdles.jpg) | ![Ring road in the map viewer](screenshots/05-viewer-ring-road.jpg) |
| ![Lake city in the map viewer](screenshots/06-viewer-lake-city.jpg) | ![River city in the map viewer](screenshots/08-viewer-river-city.jpg) |

More: [Central park](screenshots/07-viewer-central-park.jpg), [Grid city](screenshots/09-viewer-grid-city.jpg),
[Lake city downtown](screenshots/11-viewer-lake-downtown.jpg), [every asset](screenshots/10-asset-gallery.jpg).

## Open it

Nothing to install, and no server is needed.

- **Double-click `index.html`** to open it in your browser. `assets.html` shows every sprite.
- If your browser blocks local files, serve the folder instead:

  ```bash
  php -S 127.0.0.1:5190 -t courier-war-city-map
  ```

  then open <http://127.0.0.1:5190/>.

## Playing

After a 3-2-1 countdown, the timer starts at about 2:10 (it depends on the map). Reach the red
delivery pin before the timer runs out, without losing all three lives.

| Key | Action |
| --- | --- |
| ↑ | Accelerate (release to coast) |
| ↓ | Brake; hold when stopped to turn around |
| ← / → | Move into the next lane on that side when the road has one. Otherwise turn on the indicator to turn at the next junction; press again to cancel |
| Q / W / E | Speed Boost (5 s) · Shield (6 s, takes one hit or breaks one road block) · Reveal Route (6 s) |
| P | Autopilot on or off |
| R · Enter · N | Restart · next map (after a run) · day or night |

The toolbar has the map list, Restart, Autopilot, the **Saboteur bot** switch, Night, Traffic and
**Map viewer**.

### City rules

- **Roads only.** The courier drives on roads and bridges, in the traffic lanes, and never
  through buildings, parks, water, tunnels or alleys.
- **Keep to the right.** On every road one side runs one way and the other side the other way.
  Cars and the courier stay in their lane, and turns end in the proper lane.
- **No driving through cars.** You wait behind the car in front. On roads with two lanes each
  way you can change lanes to pass it. Cars brake for you and give way at junctions.
- **Red lights.** As in the game, lights are green until the saboteur turns a junction red.
  Running a red light costs a life and stuns you for 1.5 s, unless the Shield is on. The
  autopilot always waits for green.
- **Road blocks.** A road block closes the whole width of a road. The courier stops in front of
  it and turns around to find another way. The Shield breaks through one.
- **Traffic turns.** Cars, taxis, buses and vans go straight or turn at junctions and make
  U-turns at dead ends and the map edge, so none of them vanish.

### Finding the way

- **Fog of war.** Only the blocks around the courier are visible, and they stay revealed as you
  ride. This applies to the main view and the minimap. The camera follows the courier, looking
  ahead of it, and cannot zoom out to the whole city.
- **The delivery** is always shown as a light beacon, a pulsing pin on the minimap and a red
  arrow at the screen edge with the straight-line distance. The minimap also draws your trail and
  the hurdles you have seen.
- **Reveal Route (E)** draws the shortest way around the current hurdles for 6 seconds.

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
| `&saboteur=0` | Switch off the saboteur bot |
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
│   ├── TrafficSimulation.js  lanes, turns, U-turns, giving way, red lights, road blocks, lane routes
│   ├── GameSession.js        timer, lives, abilities, hurdles, fog of war, trail
│   ├── CourierDriver.js      the courier's controls and autopilot
│   ├── SaboteurBot.js        places red lights and road blocks on your predicted route
│   ├── CityRenderer.js       camera, ground chunks, depth-sorted sprites, fog, beacon, night, minimap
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
- **Driving:** courier speeds by road class, braking and turn speed at the top of
  `js/CourierDriver.js`. Car speeds and density are at the top of `js/TrafficSimulation.js`.
- **Saboteur bot:** hurdle durations, cooldowns, the active limit and the safe distance at the
  top of `js/SaboteurBot.js`.
- **Assets:** every sprite is a function in `tools/build-assets.mjs` that draws on a 64 × 32 px
  isometric tile. The courier is `courier-px/nx/py/ny`, the road block is `roadblock-x/y`.
- **Screenshots:** the screenshot script borrows `playwright-core` from
  `courier-war-game/frontend/node_modules` (run `npm install` there once). It uses the installed
  Edge or Chrome; set `CW_BROWSER_CHANNEL=chrome` to choose Chrome.

## Merging into the game

Not done yet. This is the plan if the preview is approved.

1. **Generator.** Move the three preview steps (avenue plans, road connectivity, opposite-corner
   start and delivery) into the backend's `CityMapGenerationBuilder`, then run the backend tests
   and `CityMapValidator` on a range of seeds.
2. **Movement.** The game moves the courier one tile per step on the server. Lane driving needs
   the server to accept lane positions and turns, so the rules engine can check:
   - lane discipline;
   - red-light crossings at junction stop lines;
   - road blocks across the full width.

   `TrafficSimulation` lanes and exits are the model to port. Traffic itself can stay on the
   client as scenery, or be seeded identically on both clients.
3. **Hurdles and rules.** Red lights (inactive until the saboteur activates them) and road blocks
   already match the game's hurdles. Lives, stun and the Q / W / E abilities match the game's
   values, and the game's config endpoint should supply them.
4. **Rendering.** Load the SVG sprites as Phaser textures from the manifest (64 × 32 tiles, or at
   half scale), port the decorator and ground painter to TypeScript, and sort sprites by `x + y`.
   The fog, beacon, edge arrow and minimap become the Courier HUD.

## Checks

Last run: 2026-12-16 on Windows, Edge headless, 1600 × 900.

### Maps

`export-maps.php` exported all five maps. Each passed `CityMapValidator` with 0 warnings, and
every road tile can be reached by driving from the start.

### Simulations in Node

All five maps, the real scripts, 30 steps a second.

| Test | Result |
| --- | --- |
| Autopilot, no saboteur | Delivered on every map in 53–90 s |
| Autopilot against the saboteur bot | Delivered on every map in 89–146 s. River city is slower than its timer, so the autopilot can lose there; a player who runs a red light can be quicker |
| Traffic | About 95% of the 330 cars moving at any moment, none stuck for more than 20 s |

### Rule tests (Node)

All passed:

- running a red light costs a life;
- with the Shield on, a red light costs nothing;
- a road block stops the courier short of it, and the courier turns around;
- a random 90 s manual drive stayed on the road in all 2,700 samples.

### Browser

A headless browser play test (Edge) passed for:

- countdown and timer;
- accelerating;
- the indicator turning right at the next junction;
- the Boost and Reveal abilities;
- autopilot progress;
- switching to the map viewer and night mode.

There were no page errors. `capture-screenshots.mjs` saved all eleven pictures, also with no
page errors.

### Speed (headless)

| View | Frames per second |
| --- | --- |
| Play mode | 65–130 |
| Map viewer | 58–144 |

Real GPU browsers and real players have not been tested yet.
