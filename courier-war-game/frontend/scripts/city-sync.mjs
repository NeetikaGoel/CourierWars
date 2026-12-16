// Copies the isometric city renderer and its SVG assets from courier-war-city-map (their source)
// into public/city, where the match screen loads them. Run after changing anything there:
//   npm run city-sync
// npm test fails when the copies are out of date (tests/CitySync.test.mjs).
import { cpSync, mkdirSync, rmSync } from "node:fs";
import { fileURLToPath } from "node:url";

export const CITY_SOURCE = fileURLToPath(new URL("../../../courier-war-city-map/", import.meta.url));
export const CITY_TARGET = fileURLToPath(new URL("../public/city/", import.meta.url));
// the renderer and what it needs; the preview's own game rules (session, courier, bot) stay there
export const CITY_SCRIPTS = ["CityMapModel.js", "CityDecorator.js", "GroundPainter.js", "TrafficSimulation.js", "CityRenderer.js"];

export function citySync() {
  rmSync(CITY_TARGET, { recursive: true, force: true });
  mkdirSync(CITY_TARGET + "js", { recursive: true });
  for (const name of CITY_SCRIPTS) cpSync(CITY_SOURCE + "js/" + name, CITY_TARGET + "js/" + name);
  cpSync(CITY_SOURCE + "assets", CITY_TARGET + "assets", { recursive: true });
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  citySync();
  console.log(`copied ${CITY_SCRIPTS.length} scripts and the assets to ${CITY_TARGET}`);
}
