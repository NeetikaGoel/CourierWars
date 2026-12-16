// Opens the city map in a headless Edge (Windows) or Chrome and saves screenshots to screenshots/.
// It borrows playwright-core from the game's frontend, so run `npm install` there once first.
//
//   node courier-war-city-map/tools/capture-screenshots.mjs
//
// Set CW_BROWSER_CHANNEL=chrome (or msedge) to pick the browser. Also checks that the page drew
// frames without console errors, and exits 1 if it did not.

import { mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(join(ROOT, "..", "courier-war-game", "frontend", "package.json"));
const { chromium } = require("playwright-core");

const OUTPUT = join(ROOT, "screenshots");
const PAGE = pathToFileURL(join(ROOT, "index.html")).href;
const channel = process.env.CW_BROWSER_CHANNEL ?? (process.platform === "win32" ? "msedge" : "chrome");

// play shots run the autopilot for `wait` seconds; `stage` runs in the page first (hurdles ahead)
const STAGE_HURDLES = `(() => {
  const v = window.cityViewer, vehicle = v.courier.vehicle, lane = vehicle.lane, model = v.model;
  const along = Math.floor(vehicle.s + lane.dir * 4);
  const tile = lane.axis === "x" ? model.index(along, lane.line) : model.index(lane.line, along);
  v.session.hurdleAdd({ type: "roadblock", tiles: [tile], axis: lane.axis === "x" ? "y" : "x", duration: 30 });
  const signal = [...v.traffic.signalTiles.entries()].sort((a, b) => {
    const distance = ([, tiles]) => Math.min(...[...tiles].map((index) => Math.hypot(index % model.width - vehicle.x, Math.floor(index / model.width) - vehicle.y)));
    return distance(a) - distance(b);
  })[0];
  v.session.hurdleAdd({ type: "red", signalId: signal[0], tiles: [...signal[1]], duration: 30 });
})()`;

const SHOTS = [
  { file: "01-play-grid-city.jpg", query: "seed=20260531&auto=1&saboteur=0", wait: 12 },
  { file: "02-play-central-park-night.jpg", query: "seed=20261216&auto=1&night=1&saboteur=0", wait: 14 },
  { file: "03-play-reveal-route.jpg", query: "seed=77777&auto=1&saboteur=0", wait: 9, keys: ["e"] },
  { file: "04-play-hurdles.jpg", query: "seed=31415&saboteur=0", wait: 4.5, stage: STAGE_HURDLES },
  { file: "05-viewer-ring-road.jpg", query: "mode=view&seed=31415" },
  { file: "06-viewer-lake-city.jpg", query: "mode=view&seed=880001" },
  { file: "07-viewer-central-park.jpg", query: "mode=view&seed=20261216" },
  { file: "08-viewer-river-city.jpg", query: "mode=view&seed=77777" },
  { file: "09-viewer-grid-city.jpg", query: "mode=view&seed=20260531" },
  { file: "11-viewer-lake-downtown.jpg", query: "mode=view&seed=880001&tile=downtown&zoom=0.95&ui=0" },
];

mkdirSync(OUTPUT, { recursive: true });
const browser = await chromium.launch({ channel });
const errors = [];
try {
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  page.on("pageerror", (error) => errors.push(error.message));
  for (const shot of SHOTS) {
    await page.goto(`${PAGE}${shot.query ? "?" + shot.query : ""}`);
    await page.waitForFunction(() => window.cityViewer && window.cityViewer.framesDrawn > 20, null, { timeout: 30000 });
    if (shot.stage) await page.evaluate(shot.stage);
    if (shot.wait) {
      await page.waitForFunction(() => window.cityViewer.session.state !== "countdown", null, { timeout: 10000 });
      await page.waitForTimeout(shot.wait * 1000 - (shot.keys ? 1500 : 0));
      for (const key of shot.keys ?? []) await page.keyboard.press(key);
    }
    await page.waitForTimeout(1500);
    await page.screenshot({ path: join(OUTPUT, shot.file), type: "jpeg", quality: 85 });
    const frames = await page.evaluate(() => window.cityViewer.framesDrawn);
    const fps = await page.evaluate(() => (document.getElementById("stats").textContent.match(/(\d+) fps/) || [])[1]);
    console.log(`saved ${shot.file} (${frames} frames drawn, ${fps ?? "?"} fps headless)`);
  }
  const gallery = await browser.newPage({ viewport: { width: 1500, height: 1000 } });
  gallery.on("pageerror", (error) => errors.push(error.message));
  await gallery.goto(pathToFileURL(join(ROOT, "assets.html")).href);
  await gallery.waitForFunction(() => [...document.images].every((image) => image.complete && image.naturalWidth > 0), null, { timeout: 30000 });
  await gallery.screenshot({ path: join(OUTPUT, "10-asset-gallery.jpg"), fullPage: true, type: "jpeg", quality: 85 });
  console.log("saved 10-asset-gallery.jpg");
} finally {
  await browser.close();
}

if (errors.length) {
  console.error(`page errors:\n${errors.join("\n")}`);
  process.exit(1);
}
console.log("no page errors");
