import assert from "node:assert/strict";
import test from "node:test";

import { levelFromXp, playerResultsGet, playerSummaryGet, rankFromLevel } from "../src/pages/shared/ui/PlayerProgress.ts";
import { CITY_PLANS, cityPlanNameGet, cityPreviewSvg } from "../src/pages/shared/ui/CityPreview.ts";

test("levels start at 50 * L * (L - 1) xp", () => {
  assert.deepEqual(levelFromXp(0), { level: 1, levelXp: 0, levelSpan: 100 });
  assert.deepEqual(levelFromXp(99), { level: 1, levelXp: 99, levelSpan: 100 });
  assert.deepEqual(levelFromXp(100), { level: 2, levelXp: 0, levelSpan: 200 });
  assert.deepEqual(levelFromXp(1000), { level: 5, levelXp: 0, levelSpan: 500 });
});

test("ranks follow the level thresholds", () => {
  assert.equal(rankFromLevel(1), "Rookie");
  assert.equal(rankFromLevel(3), "Runner");
  assert.equal(rankFromLevel(7), "Veteran");
  assert.equal(rankFromLevel(8), "Elite");
  assert.equal(rankFromLevel(40), "Legend");
});

const onlineMatch = (outcome, endedAt) => ({
  matchId: endedAt,
  role: "courier",
  outcome,
  endReason: "delivered",
  difficulty: "medium",
  opponentName: "Rival",
  matchTimeMs: 60000,
  deliveryProgressPct: 100,
  endedAt,
});

test("summary merges online and bot results and counts streaks", () => {
  const profile = {
    user: { name: "Nova" },
    stats: { totalMatches: 3, totalWins: 2, courierMatches: 3, courierWins: 2 },
    recentMatches: [onlineMatch("win", "2026-01-03"), onlineMatch("loss", "2026-01-02"), onlineMatch("win", "2026-01-01")],
    botStats: {
      bot: { matches: 1, wins: 1, saboteurMatches: 1, saboteurWins: 1 },
      recentMatches: [
        { result: "win", endedAt: "2026-01-04", matchTimeMs: 30000, role: "saboteur", mode: "bot", botIntensity: "steady", endReason: "timeout", difficulty: "easy", cityPlan: "lake" },
      ],
    },
  };

  const results = playerResultsGet(profile);
  assert.deepEqual(results.map((match) => match.endedAt), ["2026-01-04", "2026-01-03", "2026-01-02", "2026-01-01"]);
  assert.equal(results[0].opponent, "Steady bot");

  const summary = playerSummaryGet(profile);
  assert.equal(summary.totalMatches, 4);
  assert.equal(summary.totalWins, 3);
  assert.equal(summary.currentStreak, 2);
  assert.equal(summary.bestStreak, 2);
  // 3 online matches * 40 + 2 online wins * 60 + 1 bot match * 25 + 1 bot win * 35
  assert.equal(summary.xp, 300);
  assert.equal(summary.level, 3);
  assert.equal(summary.rank, "Runner");
});

test("an empty profile is level 1 with no streak", () => {
  const summary = playerSummaryGet({});
  assert.equal(summary.totalMatches, 0);
  assert.equal(summary.level, 1);
  assert.equal(summary.currentStreak, 0);
});

// each preview gets its own id prefix (cp1-, cp2-, ...) so several can share a page; ignore it when comparing
const idsStripped = (svg) => svg.replace(/cp\d+-/g, "cp#-");

test("every city plan renders a deterministic preview", () => {
  for (const plan of CITY_PLANS) {
    const svg = cityPreviewSvg(plan.id, { cells: 14, seed: 7 });
    assert.match(svg, /^<svg[^>]*class="cp /);
    assert.equal(idsStripped(svg), idsStripped(cityPreviewSvg(plan.id, { cells: 14, seed: 7 })));
  }

  assert.match(cityPreviewSvg("grid", { build: true }), /class="cp [^"]*cp-build/);
  assert.equal(cityPlanNameGet("unknown"), "Any City");
});

import { stageSizeGet } from "../src/pages/shared/ui/StageFit.ts";

test("the stage is 800 design px tall and at least 1280 wide, filling the window", () => {
  const laptop = stageSizeGet(1536, 730);
  assert.equal(laptop.height.toFixed(2), "800.00");
  assert.ok(laptop.width > 1280);
  assert.equal((laptop.width * laptop.scale).toFixed(2), "1536.00");

  const narrow = stageSizeGet(1000, 900);
  assert.equal(narrow.width.toFixed(2), "1280.00");
  assert.ok(narrow.height > 800);
  assert.equal((narrow.height * narrow.scale).toFixed(2), "900.00");
});
