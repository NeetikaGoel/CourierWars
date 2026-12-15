# Courier War city map (preview)

A standalone isometric city built from the game's own map generator, with hand-made SVG assets:
glass towers downtown, offices, shops and apartments in midtown, houses with gardens and pools in
the residential corners, warehouses, factories and container yards in the industrial corner,
parks with paths, fountains and trees, lakes with bridges, tunnels, shortcut alleys, traffic
lights, street lamps and moving traffic. It also has a night mode.

This folder is a preview only. The game does not use it yet. If the look is approved, it can be
merged into the game's Phaser match scene later (see [Merging into the game](#merging-into-the-game)).

![Whole city by day](screenshots/01-whole-city-day.jpg)

| | |
| --- | --- |
| ![Downtown](screenshots/02-downtown-day.jpg) | ![Downtown at night](screenshots/06-downtown-night.jpg) |
| ![Residential district and park](screenshots/03-residential-and-park.jpg) | ![Street level at the courier start](screenshots/07-start-street-level.jpg) |
| ![Lake and bridges](screenshots/04-lake-and-bridge.jpg) | ![Industrial district, delivery point and routes](screenshots/08-industrial-and-routes.jpg) |

More: [whole city at night](screenshots/05-whole-city-night.jpg), [another seed](screenshots/10-another-seed.jpg), [every asset](screenshots/09-asset-gallery.jpg).

## Open it

Nothing to install, and no server is needed.

- **Double-click `index.html`** (opens in your browser). `assets.html` shows every sprite.
- Or serve the folder, if your browser blocks local files:
  ```bash
  php -S 127.0.0.1:5190 -t courier-war-city-map
  ```
  then open <http://127.0.0.1:5190/>.

### Controls

| Action | How |
| --- | --- |
| Move | Drag, or arrow keys / WASD |
| Zoom | Mouse wheel, `+` / `−` buttons or keys |
| Whole city | **Whole city** button or `F` |
| Day / night | **Night** button or `N` |
| Jump to start / delivery | **Start** / **Delivery** buttons (or Shift+S / Shift+D) |
| Tile details | Hover a tile: kind, district, building, signals, entrances |
| Other maps | **Map** list (three seeds) |
| Show game routes | **Game routes**: tunnels (orange dashes) and shortcuts (blue dots) |
| Tile grid | **Grid** |

URL options, handy for links and screenshots: `?seed=880001`, `&night=1`, `&tile=48,48&zoom=1.2`,
`&traffic=0`, `&routes=0`, `&grid=1`, `&ui=0` (hides the panels).

## What is real and what is decoration

The **layout is exactly the game's**: every road, park, lake, bridge, tunnel, shortcut, signal,
start and delivery tile comes from `CityMapGenerationBuilder` in the backend for that seed. The
viewer never moves or adds a walkable tile.

The **look is decoration**, chosen deterministically from the seed:

| Game tile | Drawn as |
| --- | --- |
| Building (blocked) | A building chosen by district and by whether it faces a street. Some inner lots become plazas, parking lots, gardens or pools; they are still blocked tiles |
| Avenue / district / local road | Asphalt with lane markings, double yellow centre lines, crosswalks at junctions and sidewalks with street trees and lamps |
| Park (blocked) | Grass with hedges, paths through the middle, a fountain, benches, trees |
| Water / bridge | Lake with shores; a raised deck with railings |
| Tunnel | Covered strip with vents, portals where it enters a block; a road on top where it crosses one |
| Shortcut | Cobbled alley with a sign at the entrance |
| Traffic signal | A traffic light that cycles red / yellow / green |
| Start / delivery | Depot flag / delivery pin |

The **districts** follow the game's 3 × 3 zones: the centre zone is downtown, the four edge zones
are midtown, one corner (picked by the seed) is industrial and the other three are residential.
The cars are ambient scenery: they follow lanes and stop at red lights, but they are not part of
the game's rules.

## Folder layout

```text
courier-war-city-map/
├── index.html            the map viewer
├── assets.html           gallery of every sprite (day and night)
├── css/viewer.css
├── js/
│   ├── CityMapModel.js       reads a map: tile kinds, districts, road directions and bands, park paths
│   ├── CityDecorator.js      picks the building, tree or prop for every tile
│   ├── GroundPainter.js      paints the flat ground: roads, markings, sidewalks, lawns, water, bridges
│   ├── TrafficSimulation.js  lanes, cars, traffic light phases
│   ├── CityRenderer.js       camera, cached ground chunks, depth-sorted sprites, night, minimap
│   └── main.js               toolbar, mouse and keyboard, URL options
├── assets/               152 SVG files (76 sprites × day/night) and asset-manifest.js, all generated
├── maps/city-maps.js     three maps exported from the backend generator
├── screenshots/          the pictures above
└── tools/
    ├── build-assets.mjs        draws every SVG asset (Node, no packages)
    ├── export-maps.php         exports maps from the backend generator
    └── capture-screenshots.mjs headless screenshots and an error check
```

The scripts are plain browser scripts (no build step, no framework) so the page opens from disk.

## Change it

```bash
# from the repository root
node courier-war-city-map/tools/build-assets.mjs                   # redraw the assets after editing the script
php  courier-war-city-map/tools/export-maps.php                    # re-export the default seeds
php  courier-war-city-map/tools/export-maps.php 20260531 12345     # or your own seeds
node courier-war-city-map/tools/capture-screenshots.mjs            # refresh screenshots/ and check for page errors
```

- **Assets**: every sprite is a function in `tools/build-assets.mjs` that draws on one
  64 × 32 px isometric tile, with `(u, v, z)` coordinates (u along map x, v along map y, z height
  in pixels). Add an `assetDefine(...)` call, run the script, and the sprite appears in the
  manifest and the gallery.
- **Which building goes where**: the weighted tables at the top of `js/CityDecorator.js`.
- **Ground colours and markings**: `COLOURS` in `js/GroundPainter.js`.
- **Traffic**: speeds, vehicle mix and the light cycle at the top of `js/TrafficSimulation.js`.
- The screenshot script borrows `playwright-core` from `courier-war-game/frontend/node_modules`
  (run `npm install` there once) and uses the installed Edge or Chrome
  (`CW_BROWSER_CHANNEL=chrome` to pick).

## Merging into the game

Not done yet; this is the plan if the preview is approved.

1. The game renders 32 × 16 tiles; these sprites are drawn for 64 × 32. Either draw the map at
   64 × 32 in the match scene or load the sprites at half scale.
2. Load the SVGs (or PNGs rendered from them) as Phaser textures from the manifest, keeping each
   sprite's anchor (`anchorX`, `anchorY` = the tile centre).
3. Port `CityDecorator` and the ground rules to TypeScript next to the V7 renderer, keeping the
   backend map payload as the only source of the layout.
4. Sort sprites by `x + y` as `CityRenderer.objectsDraw` does, so the courier and hurdles are hidden
   correctly behind tall buildings.
5. Blocked tiles that look open here (parking lots, plazas, gardens) need a clear "blocked" look
   in the game, or should become buildings.

## Checks

Last run (2026-12-16, Windows, Edge headless, 1600 × 900): `capture-screenshots.mjs` saved all ten
pictures with no page errors; whole city about 140 fps, dense downtown about 55 fps. A scripted test
of the controls (hover tooltip, wheel zoom, drag, Night button and `N` key, Delivery button, map
switch, minimap click) passed. Real GPU browsers have not been measured.
