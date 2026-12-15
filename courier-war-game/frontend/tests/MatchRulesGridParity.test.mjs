import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { gridHurdleFootprint, gridIndex, gridPointFromIndex, rulesGridIsValid } from "../src/game/v7/rules/MatchRulesGridClient.ts";

// fixture made by: php backend/scripts/rules-grid-fixture.php (server-side footprints for a real generated map)
const fixture = JSON.parse(readFileSync(new URL("./fixtures/rulesGridParity.json", import.meta.url), "utf8"));

test("the fixture grid has the shape the client expects", () => {
  assert.equal(rulesGridIsValid(fixture.grid), true);
  assert.equal(gridIndex(fixture.grid, 3, 2), 2 * fixture.grid.widthTiles + 3);
  assert.deepEqual(gridPointFromIndex(fixture.grid, 2 * fixture.grid.widthTiles + 3), { x: 3, y: 2 });
});

for (const [hurdleType, expectedByIndex] of Object.entries(fixture.expected)) {
  test(`${hurdleType} hover footprint matches the server on every sampled tile`, () => {
    const rule = fixture.rules[hurdleType];
    let mismatchCount = 0;
    let firstMismatch = null;

    for (const [indexText, expectedText] of Object.entries(expectedByIndex)) {
      const point = gridPointFromIndex(fixture.grid, Number(indexText));
      const actual = gridHurdleFootprint(fixture.grid, rule, point.x, point.y, fixture.roadFootprintWidthMaxTiles)
        .slice()
        .sort((left, right) => left - right)
        .join(",");

      if (actual !== expectedText) {
        mismatchCount++;
        firstMismatch ??= { point, expectedText, actual };
      }
    }

    assert.equal(mismatchCount, 0, `first mismatch: ${JSON.stringify(firstMismatch)}`);
  });
}
