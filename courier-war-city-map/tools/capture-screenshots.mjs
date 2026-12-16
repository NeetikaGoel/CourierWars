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

const SHOTS = [
  { file: "01-grid-city.jpg", query: "seed=20260531" },
  { file: "02-central-park.jpg", query: "seed=20261216" },
  { file: "03-lake-city.jpg", query: "seed=880001" },
  { file: "04-ring-road.jpg", query: "seed=31415" },
  { file: "05-river-city.jpg", query: "seed=77777" },
  { file: "06-courier-close-up.jpg", query: "seed=77777&follow=1&zoom=2&ui=0" },
  { file: "07-central-park-downtown.jpg", query: "seed=20261216&tile=downtown&zoom=0.95&ui=0" },
  { file: "08-lake-city-downtown.jpg", query: "seed=880001&tile=downtown&zoom=0.95&ui=0" },
  { file: "09-ring-road-night.jpg", query: "seed=31415&night=1" },
  { file: "11-start-street-level.jpg", query: "seed=20260531&tile=start&zoom=1.6&ui=0" },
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
