import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import test from "node:test";

import { CITY_SCRIPTS, CITY_SOURCE, CITY_TARGET } from "../scripts/city-sync.mjs";

const filesUnder = (root, folder = "") =>
  readdirSync(root + folder).flatMap((name) => (statSync(root + folder + name).isDirectory() ? filesUnder(root, folder + name + "/") : [folder + name]));

test("public/city matches courier-war-city-map (run npm run city-sync after changing it)", () => {
  const expected = [...CITY_SCRIPTS.map((name) => "js/" + name), ...filesUnder(CITY_SOURCE, "assets/")].sort();
  assert.deepEqual(filesUnder(CITY_TARGET).sort(), expected);
  for (const file of expected) {
    assert.ok(readFileSync(CITY_SOURCE + file).equals(readFileSync(CITY_TARGET + file)), `${file} differs`);
  }
});
