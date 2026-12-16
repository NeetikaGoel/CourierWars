# Courier War city map (preview)

A standalone isometric city with hand-made SVG assets. It has five city plans with different
centres, and a courier on a scooter who rides from the start to the delivery point on the far side
of the map. The city has:

- glass towers downtown;
- offices, shops and apartments in midtown;
- houses with gardens and pools in the residential areas;
- warehouses, factories and container yards in the industrial corner;
- parks, lakes, a river, bridges, tunnels and shortcut alleys;
- traffic lights, street lamps and moving traffic;
- a night mode.

This folder is a preview only. The game does not use it yet. If the look is approved, it can be
merged into the game (see [Merging into the game](#merging-into-the-game)).

![Central park plan, whole city](screenshots/02-central-park.jpg)

| | |
| --- | --- |
| ![Grid city](screenshots/01-grid-city.jpg) | ![Lake city](screenshots/03-lake-city.jpg) |
| ![Ring road](screenshots/04-ring-road.jpg) | ![River city](screenshots/05-river-city.jpg) |
| ![The courier on its route](screenshots/06-courier-close-up.jpg) | ![Street level at the courier start](screenshots/11-start-street-level.jpg) |
| ![Downtown around the central park](screenshots/07-central-park-downtown.jpg) | ![Lake city downtown](screenshots/08-lake-city-downtown.jpg) |

More: [ring road at night](screenshots/09-ring-road-night.jpg), [every asset](screenshots/10-asset-gallery.jpg).

## Open it

Nothing to install, and no server is needed.

- **Double-click `index.html`** to open the map in your browser. `assets.html` shows every sprite.
- If your browser blocks local files, serve the folder instead:

  ```bash
  php -S 127.0.0.1:5190 -t courier-war-city-map
  ```

  then open <http://127.0.0.1:5190/>.

### The five maps

Each map uses a different plan, so the middle of the city looks different. Start and delivery sit
in opposite corners, at different tiles on every map.

| Map (seed) | Middle of the city | Start → delivery | Courier route |
| --- | --- | --- | --- |
| Grid city (20260531) | Avenues on a shifted grid, downtown in the centre | left → right | 174 tiles |
| Central park (20261216) | A large park ringed by a road and towers | top → bottom | 171 tiles |
| Lake city (880001) | A lake north of the centre with two wide bridges | right → left | 169 tiles |
| Ring road (31415) | A ring of avenues around downtown, with spokes | bottom → top | 175 tiles |
| River city (77777) | A river across the whole map, crossed by three bridges | top → bottom | 178 tiles |

Directions are screen corners: "top" is map tile 0, 0 and "bottom" is 95, 95. A diamond-shaped
map has only four corners, so the five maps share them: Central park and River city both run top to
bottom. Their tiles differ, and the river route must cross a bridge. The **Courier route** column gives
the walking distance in tiles. A straight corner-to-corner line on this 96 × 96 map would be about
170 tiles, so these routes cross almost the whole city.

### The courier

The courier is an orange cargo scooter with a red helmet. It is drawn at 1.6× scale with a
**COURIER** tag above it. Wherever a building hides it, a see-through copy shows through. It rides
the shortest walking route from **START** (green flag) to **DELIVERY** (red pin), waits there
2.5 seconds, then starts again. An orange dashed line shows the route ahead of it. The courier and
its route are a preview of how the game could look; in a match, the backend still decides moves
and timing.

### Controls

| Action | How |
| --- | --- |
| Move | Drag, or arrow keys / WASD |
| Zoom | Mouse wheel, `+` / `−` buttons or keys |
| Whole city | **Whole city** button or `F` |
| Follow the courier | **Follow courier** button or `C` (dragging stops following) |
| Courier route line | **Courier route** checkbox |
| Day / night | **Night** button or `N` |
| Jump to start / delivery | **Start** / **Delivery** buttons (or Shift+S / Shift+D) |
| Tile details | Hover a tile: kind, district, building, signals, entrances |
| Other maps | **Map** list (the five plans above) |
| Show game routes | **Game routes**: tunnels (orange dashes) and shortcuts (blue dots) |
| Tile grid | **Grid** |

URL options, useful for links and screenshots:

- `?seed=880001` opens that map;
- `&night=1` starts in night mode;
- `&tile=48,48&zoom=1.2` centres on a tile at a zoom level (`tile=downtown`, `tile=start` and `tile=delivery` also work);
- `&follow=1` follows the courier;
- `&route=0`, `&traffic=0`, `&routes=0` hide the courier route, the cars and the game routes;
- `&grid=1` shows the tile grid;
- `&ui=0` hides the panels.

## Where the maps come from

The layouts come from `tools/PreviewCityMapBuilder.php`, a preview generator built on the game's
backend generator. It reuses the backend classes unchanged:

- zones, district roads and local roads;
- parks, lakes and bridges;
- tunnels, shortcuts, intersections and traffic signals;
- hurdle candidates;
- `CityMapValidator`, which every map must pass, exactly as in the game.

It changes three steps:

1. **Avenues follow a plan.** The game's generator always places avenues on the same 3 × 3 grid,
   so its maps look alike in the middle. The preview picks one of five plans: grid, central park,
   lake, ring road or river.
2. **Connectivity.** Any road piece a plan cuts off is joined back to the main network with a short
   local road. If it cannot be joined, it becomes buildings.
3. **Start and delivery.** Each plan names two opposite corners. The delivery is the valid road
   tile near its corner with the longest walking distance from the start. The start is then
   chosen the same way from the delivery.

**The game itself is unchanged.** It still uses `CityMapGenerationBuilder`; this work does not touch
anything in `courier-war-game/`. To use these plans in real matches, move these three steps into
the backend generator (see [Merging into the game](#merging-into-the-game)).

### What is real and what is decoration

The viewer never moves or adds a walkable tile. Every road, park, lake, bridge, tunnel, shortcut,
signal, start and delivery tile is exactly what the generator exported. The **look is
decoration**, chosen deterministically from the seed:

| Map tile | Drawn as |
| --- | --- |
| Building (blocked) | A building chosen by district and by whether it faces a street. Some inner lots become plazas, parking lots, gardens or pools; they are still blocked tiles |
| Avenue / district / local road | Asphalt with lane markings, double yellow centre lines, crosswalks at junctions and sidewalks with street trees and lamps |
| Park (blocked) | Grass with hedges, paths through the middle, a fountain, benches and trees |
| Water / bridge | Lake or river with shores; one continuous raised deck with railings on the outer sides |
| Tunnel | Covered strip with vents, and portals where it enters a block; a road on top where it crosses one |
| Shortcut | Cobbled alley with a sign at the entrance |
| Traffic signal | A traffic light that cycles red / yellow / green |
| Start / delivery | Depot flag / delivery pin |

The **districts** follow the plan's downtown:

- **Downtown:** towers around the plan's centre (the park, the lake shore, the ring and so on).
- **Midtown:** a band of offices and shops around downtown.
- **Industrial:** the corner farthest from downtown.
- **Residential:** the other corners.

The cars are ambient scenery. They follow lanes and stop at red lights, but they are not part of
the game's rules.

## Folder layout

```text
courier-war-city-map/
├── index.html            the map viewer
├── assets.html           gallery of every sprite (day and night)
├── css/viewer.css
├── js/
│   ├── CityMapModel.js       reads a map: tile kinds, districts, road directions, bridges, the courier route
│   ├── CityDecorator.js      picks the building, tree or prop for every tile
│   ├── GroundPainter.js      paints the flat ground: roads, markings, sidewalks, lawns, water, bridges
│   ├── TrafficSimulation.js  lanes, cars, traffic light phases
│   ├── CourierRunner.js      moves the courier along its route
│   ├── CityRenderer.js       camera, cached ground chunks, depth-sorted sprites, courier, labels, night, minimap
│   └── main.js               toolbar, mouse and keyboard, URL options
├── assets/               160 SVG files (80 sprites × day/night) and asset-manifest.js, all generated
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
node courier-war-city-map/tools/build-assets.mjs                       # redraw the assets after editing the script
php  courier-war-city-map/tools/export-maps.php                        # re-export the five default maps
php  courier-war-city-map/tools/export-maps.php 12345 777:ring 9:river # or your own seeds (seed or seed:plan)
node courier-war-city-map/tools/capture-screenshots.mjs                # refresh screenshots/ and check for page errors
```

The plans are `grid`, `central-park`, `lake`, `ring` and `river`. A bare seed picks one from the
seed. The exporter prints each map's start, delivery and route length, and any validator warnings.

- **Assets:** every sprite is a function in `tools/build-assets.mjs`. It draws on one 64 × 32 px
  isometric tile with `(u, v, z)` coordinates: u runs along map x, v along map y, and z is the
  height in pixels. Add an `assetDefine(...)` call and run the script; the sprite then appears in
  the manifest and the gallery. The courier is `courier-px/nx/py/ny`, one sprite per direction.
- **Plans, landmarks and start/delivery corners:** `PreviewRoadNetworkGenerator` and `TARGETS` in
  `tools/PreviewCityMapBuilder.php`.
- **Which building goes where:** the weighted tables at the top of `js/CityDecorator.js`.
- **Ground colours and markings:** `COLOURS` in `js/GroundPainter.js`.
- **Traffic:** speeds, vehicle mix and the light cycle at the top of `js/TrafficSimulation.js`.
- **Courier speed and pause:** the top of `js/CourierRunner.js`. Its size is `COURIER_SCALE` in
  `js/CityRenderer.js`.
- **Screenshots:** the screenshot script borrows `playwright-core` from
  `courier-war-game/frontend/node_modules` (run `npm install` there once). It uses the installed
  Edge or Chrome; set `CW_BROWSER_CHANNEL=chrome` to choose Chrome.

## Merging into the game

Not done yet. This is the plan if the preview is approved.

1. **Generator.** Move the three preview steps (avenue plans, connectivity pass, opposite-corner
   start and delivery) from `PreviewCityMapBuilder.php` into the backend's
   `CityMapGenerationBuilder`. Run the backend tests and replay a few seeds through
   `CityMapValidator`. This changes every new match map, so it needs its own review.
2. **Tile size.** The game renders 32 × 16 tiles; these sprites are drawn for 64 × 32. Either
   draw the map at 64 × 32 in the match scene, or load the sprites at half scale.
3. **Textures.** Load the SVGs (or PNGs rendered from them) as Phaser textures from the manifest,
   keeping each sprite's anchor (`anchorX`, `anchorY` = the tile centre).
4. **Decoration.** Port `CityDecorator` and the ground rules to TypeScript next to the V7
   renderer, keeping the backend map payload as the only source of the layout.
5. **Courier and draw order.** Use the courier sprites for the Courier player's piece. Sort
   sprites by `x + y` as `CityRenderer.objectsDraw` does, and keep the see-through redraw so the
   courier stays visible behind tall buildings.
6. **Blocked lots.** Blocked tiles that look open here (parking lots, plazas, gardens) need a clear
   "blocked" look in the game, or should become buildings.

## Checks

Last run: 2026-12-16 on Windows, Edge headless, 1600 × 900.

### Maps and assets

- `export-maps.php` exported all five maps. Each passed `CityMapValidator` with 0 warnings, with
  the routes in the table above.
- Re-running the exporter and `build-assets.mjs` gave byte-identical files.

### Screenshots and controls

- `capture-screenshots.mjs` saved all eleven pictures with no page errors.
- A scripted test passed for:
  - the hover tooltip, wheel zoom and drag;
  - the Night button and the `N` key;
  - the Delivery button, the map switch and a minimap click;
  - the courier moving;
  - the Follow courier button, the `C` key, and dragging to stop following;
  - the Courier route checkbox;
  - all five maps loading with their start and delivery.

### Speed (headless, so a rough guide)

| View | Frames per second |
| --- | --- |
| Whole city | about 140 |
| Following the courier at zoom 2 | about 110–130 |
| Dense downtown at zoom 1 | about 60 |
| Dense downtown at zoom 0.6 | about 31–33 (the slowest view) |

Real GPU browsers have not been measured.
