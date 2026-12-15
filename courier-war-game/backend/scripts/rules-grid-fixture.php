<?php

declare(strict_types=1);

// writes a rules grid and server-computed hurdle footprints for one seed, so the frontend test
// (frontend/tests/MatchRulesGridParity.test.mjs) can check its TypeScript port against this PHP code
// usage: php backend/scripts/rules-grid-fixture.php [seed] [outputPath]

require_once __DIR__ . '/../config/HurdleConfig.php';
require_once __DIR__ . '/../constants/HurdleEffectValue.php';
require_once __DIR__ . '/../service/MapGenerationService.php';
require_once __DIR__ . '/../service/MatchRulesEngine.php';
require_once __DIR__ . '/../service/MatchRulesGrid.php';

$seed = (int)($argv[1] ?? 424242);
$outputPath = $argv[2] ?? __DIR__ . '/../../frontend/tests/fixtures/rulesGridParity.json';

$mapSnapshot = (new MapGenerationService())->previewMapGenerate((string)$seed);
$grid = MatchRulesGrid::fromMapSnapshot($mapSnapshot);
$rules = [];
$expected = [];

foreach (HurdleConfig::ENABLED_HURDLE_TYPES as $hurdleType) {
    $rule = HurdleConfig::ruleFor($hurdleType);
    $rules[$hurdleType] = ['target' => $rule['target'], 'footprintAlongTiles' => $rule['footprintAlongTiles'] ?? 1];
    $expected[$hurdleType] = [];
}

//every 5th walkable tile keeps the fixture small while still covering every road width, junction and feature
for ($y = 0; $y < (int)$grid['heightTiles']; $y++) {
    for ($x = 0; $x < (int)$grid['widthTiles']; $x++) {
        if (!MatchRulesGrid::isWalkable($grid, $x, $y) || MatchRulesGrid::index($grid, $x, $y) % 5 !== 0) {
            continue;
        }

        foreach (HurdleConfig::ENABLED_HURDLE_TYPES as $hurdleType) {
            $footprint = MatchRulesEngine::hurdleFootprint($grid, $hurdleType, $x, $y);
            sort($footprint);
            $expected[$hurdleType][MatchRulesGrid::index($grid, $x, $y)] = implode(',', $footprint);
        }
    }
}

$fixtureGrid = $grid;
unset($fixtureGrid['distanceToDelivery']); //not needed for footprints

$fixture = [
    'seed' => $seed,
    'roadFootprintWidthMaxTiles' => HurdleConfig::ROAD_FOOTPRINT_WIDTH_MAX_TILES,
    'rules' => $rules,
    'grid' => $fixtureGrid,
    'expected' => $expected,
];

if (!is_dir(dirname($outputPath))) {
    mkdir(dirname($outputPath), 0777, true);
}

file_put_contents($outputPath, json_encode($fixture));
echo 'wrote ' . $outputPath . ' (' . round(filesize($outputPath) / 1024) . " KB)\n";
